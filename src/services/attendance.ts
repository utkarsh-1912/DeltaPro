import type { AttendanceLog, AttendanceSettings, User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit, notify, type Db } from "@/lib/activity";
import { HttpError, assertCanApproveFor, isPeopleAdmin, type SessionUser } from "@/lib/api";
import { emitEvent, scheduleDispatch, type EventType } from "@/integrations/events";
import { formatMoment, localNow, type Region } from "@/lib/region";
import { requireOrgId } from "@/server/context";
import { regionForUser } from "./region";
import { addDay } from "./scheduling/guard";
import { approversFor, haversineMeters, managerOf, parseDay, person } from "./shared";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
export const REGULARIZATION_TYPES = ["CLOCK_IN", "CLOCK_OUT", "FULL_DAY"] as const;
type RegularizationType = (typeof REGULARIZATION_TYPES)[number];
const CORRECTION: Record<string, string> = { CLOCK_IN: "clock-in", CLOCK_OUT: "clock-out", FULL_DAY: "full day" };

/** The instant a clock in `timezone` shows this day and minute. Right on both sides of a clock change. */
export function zonedInstant(day: string, minute: number, timezone: string): Date {
    const wall = Date.parse(`${day}T00:00:00Z`) + minute * MINUTE;
    const offset = (at: number) => {
        const local = localNow(timezone, new Date(at));
        return Date.parse(`${local.day}T00:00:00Z`) + local.minute * MINUTE - Math.floor(at / MINUTE) * MINUTE;
    };
    const guess = wall - offset(wall);
    return new Date(wall - offset(guess));
}

/** Contracted minutes on one working day. */
export const dailyMinutes = (r: Pick<Region, "weeklyHours" | "workDays">) => (r.workDays.length ? Math.round((r.weeklyHours * 60) / r.workDays.length) : 0);

/** Changes to one person's sessions happen one at a time, so a double click can't open two. Held until the transaction ends. */
const lockSessions = (tx: Db, userId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`attendance:${userId}`}))`;

export async function getAttendanceSettings(db: Db = prisma): Promise<AttendanceSettings> {
    const existing = await db.attendanceSettings.findFirst();
    return existing ?? db.attendanceSettings.upsert({ where: { organizationId: requireOrgId() }, create: {}, update: {} });
}

/** The area this person clocks in from: their location's office, or else the organization's. Null when the check is off. */
async function geofenceOf(s: AttendanceSettings, userId: string) {
    if (!s.geofencingEnabled) return null;
    const own = await prisma.location.findFirst({ where: { officeLat: { not: null }, people: { some: { userId } } }, select: { officeLat: true, officeLng: true, allowedRadius: true } });
    if (own && own.officeLat !== null && own.officeLng !== null) return { lat: own.officeLat, lng: own.officeLng, radius: own.allowedRadius };
    if (s.officeLat === null || s.officeLng === null) throw new HttpError(409, "The office location isn't set, so office clock-ins can't be checked. Ask HR or an admin to set it for your location or in the attendance settings.");
    return { lat: s.officeLat, lng: s.officeLng, radius: s.allowedRadius };
}

type Person = Pick<User, "id" | "name" | "email">;

async function emitLog(db: Db, type: EventType, log: AttendanceLog, user: Person, actor: SessionUser | null, extra: Record<string, unknown> = {}) {
    await emitEvent(db, {
        type,
        subject: { type: "AttendanceLog", id: log.id },
        actor,
        data: {
            log: {
                id: log.id,
                loginTime: log.loginTime.toISOString(),
                logoutTime: log.logoutTime?.toISOString() ?? null,
                isWfh: log.isWfh,
                location: log.loginLocation,
                distanceMeters: log.distanceMeters,
                source: log.source,
                reason: log.autoLogoutReason,
            },
            user: person(user),
            manager: await managerOf(user.id, db),
            ...extra,
        },
    });
}

export type Coordinates = { latitude?: number | null; longitude?: number | null; accuracy?: number | null };

export async function clockIn(actor: SessionUser, input: Coordinates & { isWfh?: boolean }) {
    const settings = await getAttendanceSettings();
    const isWfh = !!input.isWfh;
    let distanceMeters: number | null = null;
    const fence = isWfh ? null : await geofenceOf(settings, actor.id);

    if (isWfh && !settings.wfhAllowed) throw new HttpError(403, "Remote work is turned off. Clock in from the office.");
    if (fence) {
        if (input.latitude == null || input.longitude == null) throw new HttpError(400, "Your location is needed to clock in at the office. Allow location access in your browser and try again.");
        if (input.accuracy != null && input.accuracy > settings.maxAccuracyMeters) {
            throw new HttpError(422, `Your location is only accurate to ${Math.round(input.accuracy)} m (limit ${settings.maxAccuracyMeters} m). Move near a window and try again.`);
        }
        distanceMeters = haversineMeters(input.latitude, input.longitude, fence.lat, fence.lng);
        if (distanceMeters > fence.radius) {
            throw new HttpError(422, `You are ${Math.round(distanceMeters)} m from the office and the limit is ${fence.radius} m. Move closer${settings.wfhAllowed ? ", or clock in as remote" : ""}.`);
        }
    }

    const log = await prisma.$transaction(async tx => {
        await lockSessions(tx, actor.id);
        const open = await tx.attendanceLog.findFirst({ where: { userId: actor.id, logoutTime: null } });
        if (open) throw new HttpError(409, "You are already clocked in. Clock out first.");
        const created = await tx.attendanceLog.create({
            data: {
                userId: actor.id,
                loginTime: new Date(),
                loginLocation: isWfh ? "Remote" : "Office",
                // Coordinates are kept only when they were needed to check the office.
                latitude: fence ? input.latitude : null,
                longitude: fence ? input.longitude : null,
                accuracy: fence ? input.accuracy : null,
                distanceMeters,
                isWfh,
                status: "LOGGED_IN",
                source: "WEB",
            },
            include: { user: { select: { id: true, name: true, email: true } } },
        });
        await emitLog(tx, "attendance.clocked_in", created, created.user, actor);
        return created;
    });
    scheduleDispatch();
    return log;
}

export async function clockOut(actor: SessionUser, logId: string, input: Coordinates & { reason?: string | null }) {
    const log = await prisma.attendanceLog.findUnique({ where: { id: logId }, include: { user: { select: { id: true, name: true, email: true } } } });
    if (!log) throw new HttpError(404, "Attendance log not found.");
    if (log.userId !== actor.id && !isPeopleAdmin(actor)) throw new HttpError(403, "You can only clock out your own session.");
    if (log.logoutTime) throw new HttpError(409, "This session is already closed.");

    const settings = await getAttendanceSettings();
    const located = !log.isWfh && settings.geofencingEnabled;
    let auto = false;
    if (input.reason === "OUT_OF_RANGE") {
        const fence = located && settings.autoLogoutOutOfRange ? await geofenceOf(settings, log.userId) : null;
        if (!fence) throw new HttpError(400, "Automatic clock-out does not apply to this session.");
        if (input.latitude == null || input.longitude == null) throw new HttpError(400, "Location is required.");
        const dist = haversineMeters(input.latitude, input.longitude, fence.lat, fence.lng);
        // A vague fix could be wrong by its accuracy, so it only counts when the person is outside for certain.
        if (dist - (input.accuracy ?? 0) <= fence.radius) throw new HttpError(409, "You are still inside the office radius.");
        auto = true;
    }

    const closed = await prisma.$transaction(async tx => {
        const changed = await tx.attendanceLog.updateMany({
            where: { id: log.id, logoutTime: null },
            data: {
                logoutTime: new Date(),
                logoutLocation: log.isWfh ? "Remote" : auto ? "Left office radius" : "Office",
                logoutLatitude: located ? input.latitude : null,
                logoutLongitude: located ? input.longitude : null,
                status: auto ? "AUTO_LOGOUT" : "LOGGED_OUT",
                autoLogoutReason: auto ? "OUT_OF_RANGE" : null,
            },
        });
        if (changed.count === 0) throw new HttpError(409, "This session is already closed.");
        const fresh = await tx.attendanceLog.findUniqueOrThrow({ where: { id: log.id } });
        await emitLog(tx, auto ? "attendance.auto_logged_out" : "attendance.clocked_out", fresh, log.user, actor);
        return fresh;
    });
    scheduleDispatch();
    return closed;
}

/** Close sessions left open longer than settings.autoLogoutHours. Run from cron. */
export async function autoLogoutStale(now = new Date()) {
    const settings = await getAttendanceSettings();
    const cutoff = new Date(now.getTime() - settings.autoLogoutHours * HOUR);
    const stale = await prisma.attendanceLog.findMany({
        where: { logoutTime: null, loginTime: { lt: cutoff } },
        include: { user: { select: { id: true, name: true, email: true } } },
        take: 500,
    });
    let closed = 0;
    for (const log of stale) {
        const region = await regionForUser(log.userId);
        await prisma.$transaction(async tx => {
            const changed = await tx.attendanceLog.updateMany({
                where: { id: log.id, logoutTime: null },
                data: {
                    logoutTime: new Date(log.loginTime.getTime() + settings.autoLogoutHours * HOUR),
                    logoutLocation: "Auto clock-out",
                    status: "AUTO_LOGOUT",
                    autoLogoutReason: "MAX_HOURS",
                },
            });
            if (changed.count === 0) return;
            closed++;
            const fresh = await tx.attendanceLog.findUniqueOrThrow({ where: { id: log.id } });
            await emitLog(tx, "attendance.auto_logged_out", fresh, log.user, null, { maxHours: settings.autoLogoutHours });
            await notify(tx, log.userId, "Clocked out automatically", `Your session from ${formatMoment(log.loginTime, region)} ran past ${settings.autoLogoutHours} hours. If the end time is wrong, ask for a correction.`, "alert");
        });
    }
    if (closed) scheduleDispatch();
    return { closed };
}

/** A punch from an attendance device. AUTO toggles based on whether a session is open. */
export async function recordPunch(userId: string, at: Date, direction: "IN" | "OUT" | "AUTO", deviceId?: string, origin?: string) {
    if (Number.isNaN(at.getTime())) throw new HttpError(400, "Invalid timestamp");
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, name: true, email: true } });
    return prisma.$transaction(async tx => {
        await lockSessions(tx, userId);
        const open = await tx.attendanceLog.findFirst({ where: { userId, logoutTime: null }, orderBy: { loginTime: "desc" } });
        const dir = direction === "AUTO" ? (open ? "OUT" : "IN") : direction;
        if (dir === "IN") {
            if (open) return { ok: true, message: "Already clocked in; punch ignored." };
            const log = await tx.attendanceLog.create({
                data: { userId, loginTime: at, loginLocation: deviceId ? `Device ${deviceId}` : "Device", status: "LOGGED_IN", source: "DEVICE" },
            });
            await emitLog(tx, "attendance.clocked_in", log, user, null, { origin });
            return { ok: true, message: `Clocked in at ${at.toISOString()}` };
        }
        if (!open) return { ok: false, message: "No open session to clock out." };
        if (at < open.loginTime) return { ok: false, message: "Punch-out is earlier than the open clock-in." };
        const log = await tx.attendanceLog.update({
            where: { id: open.id },
            data: { logoutTime: at, logoutLocation: deviceId ? `Device ${deviceId}` : "Device", status: "LOGGED_OUT" },
        });
        await emitLog(tx, "attendance.clocked_out", log, user, null, { origin });
        return { ok: true, message: `Clocked out at ${at.toISOString()}` };
    });
}

// ---------- Corrections ----------

/** The person's local day around an instant, as a range of instants. */
function localDayRange(at: Date, timezone: string) {
    const { day } = localNow(timezone, at);
    return { gte: zonedInstant(day, 0, timezone), lt: zonedInstant(addDay(day, 1), 0, timezone) };
}

/** `date` and `time` are what the person's own clock showed. For a full day, `time` is when they started. */
export async function createRegularization(actor: SessionUser, input: { type: RegularizationType; date: string; time: string; reason: string }) {
    if (!REGULARIZATION_TYPES.includes(input.type)) throw new HttpError(400, `Type must be one of ${REGULARIZATION_TYPES.join(", ")}.`);
    const clock = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(input.time);
    parseDay(input.date);
    if (!clock) throw new HttpError(400, "Enter the time as hours and minutes, like 09:00.");
    if (input.reason.trim().length < 3) throw new HttpError(400, "Give a reason for the correction.");
    const region = await regionForUser(actor.id);
    const at = zonedInstant(input.date, Number(clock[1]) * 60 + Number(clock[2]), region.timezone);
    const end = input.type === "FULL_DAY" ? at.getTime() + dailyMinutes(region) * MINUTE : at.getTime();
    if (end > Date.now()) throw new HttpError(400, input.type === "FULL_DAY" ? "That working day hasn't finished yet." : "You can only correct a time that has passed.");

    const created = await prisma.$transaction(async tx => {
        await lockSessions(tx, actor.id);
        const day = localDayRange(at, region.timezone);
        const dup = await tx.attendanceRequest.findFirst({ where: { userId: actor.id, status: "PENDING", type: input.type, date: day } });
        if (dup) throw new HttpError(409, "You already have a pending correction like this for that day.");
        if (input.type === "FULL_DAY") await assertNoSessions(tx, actor.id, day);
        const req = await tx.attendanceRequest.create({
            data: { userId: actor.id, type: input.type, date: at, reason: input.reason.trim() },
            include: { user: { select: { id: true, name: true, email: true } } },
        });
        const managers = await approversFor(actor.id, tx);
        await emitEvent(tx, {
            type: "attendance.regularization_requested",
            subject: { type: "AttendanceRequest", id: req.id },
            actor,
            data: { request: { id: req.id, type: req.type, date: req.date.toISOString(), reason: req.reason, status: req.status }, user: person(req.user), managers },
        });
        for (const m of managers) await notify(tx, m.id, "Attendance correction", `${req.user.name ?? req.user.email} asked for a ${CORRECTION[req.type]} correction.`, "alert");
        return req;
    });
    scheduleDispatch();
    return created;
}

export async function decideRegularization(actor: SessionUser, id: string, status: "APPROVED" | "REJECTED", opts: { origin?: string | null } = {}) {
    if (status !== "APPROVED" && status !== "REJECTED") throw new HttpError(400, "Status must be APPROVED or REJECTED.");
    const req = await prisma.attendanceRequest.findUnique({ where: { id }, include: { user: { select: { id: true, name: true, email: true } } } });
    if (!req) throw new HttpError(404, "Request not found.");
    await assertCanApproveFor(actor, req.userId);
    if (req.status !== "PENDING") throw new HttpError(409, `This request is already ${req.status.toLowerCase()}.`);

    const updated = await prisma.$transaction(async tx => {
        const changed = await tx.attendanceRequest.updateMany({ where: { id, status: "PENDING" }, data: { status, approverId: actor.id } });
        if (changed.count === 0) throw new HttpError(409, "Someone else has already decided this request.");

        if (status === "APPROVED") await applyRegularization(tx, req.userId, req.type, req.date);

        const fresh = await tx.attendanceRequest.findUniqueOrThrow({ where: { id }, include: { approver: { select: { id: true, name: true, email: true } } } });
        await emitEvent(tx, {
            type: "attendance.regularization_decided",
            subject: { type: "AttendanceRequest", id },
            actor,
            origin: opts.origin,
            data: { request: { id, type: fresh.type, date: fresh.date.toISOString(), reason: fresh.reason, status }, user: person(req.user), approver: person(fresh.approver) },
        });
        await audit(tx, actor.id, `attendance.regularization_${status.toLowerCase()}`, "AttendanceRequest", id);
        await notify(tx, req.userId, `Attendance correction ${status.toLowerCase()}`, `Your ${CORRECTION[req.type]} correction was ${status.toLowerCase()}.`, status === "APPROVED" ? "success" : "alert");
        return fresh;
    });
    scheduleDispatch();
    return updated;
}

async function assertNoSessions(tx: Db, userId: string, day: { gte: Date; lt: Date }) {
    if (await tx.attendanceLog.findFirst({ where: { userId, loginTime: day }, select: { id: true } })) {
        throw new HttpError(409, "There are already hours on that day. Correct the clock-in or clock-out instead.");
    }
}

/** Turn an approved correction into attendance log changes. */
async function applyRegularization(tx: Db, userId: string, type: string, at: Date) {
    await lockSessions(tx, userId);
    const region = await regionForUser(userId, tx);
    const day = localDayRange(at, region.timezone);
    const length = dailyMinutes(region) * MINUTE;
    const base = { userId, loginLocation: "Correction", source: "REGULARIZATION", status: "LOGGED_OUT" };

    if (type === "FULL_DAY") {
        await assertNoSessions(tx, userId, day);
        await tx.attendanceLog.create({ data: { ...base, loginTime: at, logoutTime: new Date(at.getTime() + length) } });
    } else if (type === "CLOCK_IN") {
        const first = await tx.attendanceLog.findFirst({ where: { userId, loginTime: day }, orderBy: { loginTime: "asc" } });
        if (first?.logoutTime && first.logoutTime <= at) throw new HttpError(409, "The corrected clock-in is after that day's first clock-out. Reject it and ask for a new time.");
        if (first) await tx.attendanceLog.update({ where: { id: first.id }, data: { loginTime: at } });
        else await tx.attendanceLog.create({ data: { ...base, loginTime: at, logoutTime: new Date(Math.min(at.getTime() + length, Date.now())) } });
    } else if (type === "CLOCK_OUT") {
        // A session from the evening before counts if it is open, was closed automatically, or ended on this day.
        const last = await tx.attendanceLog.findFirst({
            where: {
                userId,
                loginTime: { gte: new Date(at.getTime() - 24 * HOUR), lt: at },
                OR: [{ loginTime: day }, { logoutTime: null }, { status: "AUTO_LOGOUT" }, { logoutTime: { gte: day.gte } }],
            },
            orderBy: { loginTime: "desc" },
        });
        if (last) await tx.attendanceLog.update({ where: { id: last.id }, data: { logoutTime: at, status: "LOGGED_OUT", autoLogoutReason: null } });
        else {
            // Starts one working day earlier, or when the session before it ended, so no time is counted twice.
            const start = new Date(at.getTime() - length);
            const before = await tx.attendanceLog.findFirst({ where: { userId, logoutTime: { gt: start, lte: at } }, orderBy: { logoutTime: "desc" } });
            await tx.attendanceLog.create({ data: { ...base, loginTime: before?.logoutTime ?? start, logoutTime: at } });
        }
    }
}
