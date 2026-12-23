import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/activity";
import { HttpError, canActOnUser, scopeByUser, type SessionUser } from "@/lib/api";
import { newestFirst, sortedBy, type PageInput } from "@/lib/paging";
import { localNow } from "@/lib/region";
import { offDaysFor, orgRegion, regionForUser } from "./region";
import { addDay, daysBetween, planFor, shiftMinutes, startMinute, weekday } from "./scheduling/guard";
import { plansAround } from "./scheduling/plans";
import { isUnavailableOn, unavailabilityFor } from "./scheduling/setup";
import { parseDay } from "./shared";
import { dailyMinutes, getAttendanceSettings, zonedInstant } from "./attendance";

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const LATE_AFTER = 15;
const SHORT_BY = 30;

const USER_SELECT = { select: { name: true, image: true, role: true } } as const;
const USER_WITH_ZONE = { select: { name: true, image: true, role: true, profile: { select: { timezone: true, location: { select: { timezone: true } } } } } } as const;

/** Swaps the profile for the one thing a list needs from it: the timezone the person's times are shown in. */
function withTimezone<T extends { user: { profile: { timezone: string | null; location: { timezone: string } | null } | null } }>(rows: T[], fallback: string) {
    return rows.map(({ user, ...row }) => {
        const { profile, ...rest } = user as T["user"];
        return { ...row, user: rest, timezone: profile?.timezone ?? profile?.location?.timezone ?? fallback };
    });
}

export type DateRange = { start: Date | null; end: Date | null };

const rangeWhere = ({ start, end }: DateRange) =>
    start || end ? { loginTime: { ...(start ? { gte: start } : {}), ...(end ? { lte: end } : {}) } } : {};

const minutesBetween = (from: Date, to: Date) => Math.max(0, Math.floor((to.getTime() - from.getTime()) / MINUTE));

/** The seven days of the week that holds `day`, starting on the person's first day of the week. */
export function weekOf(day: string, weekStart: number): string[] {
    const first = addDay(day, -((weekday(day) - weekStart + 7) % 7));
    return daysBetween(first, addDay(first, 6));
}

/** Hours worked this week against contracted hours. The week begins and ends in the person's own timezone. */
export async function weeklyMetrics(userId: string, anchor: Date) {
    const region = await regionForUser(userId);
    const days = weekOf(localNow(region.timezone, anchor).day, region.weekStart);
    const from = zonedInstant(days[0], 0, region.timezone);
    const to = zonedInstant(addDay(days[6], 1), 0, region.timezone);
    const logs = await prisma.attendanceLog.findMany({ where: { userId, loginTime: { gte: from, lt: to } }, select: { loginTime: true, logoutTime: true } });
    const totalMinutes = logs.reduce((sum, l) => sum + minutesBetween(l.loginTime, l.logoutTime ?? new Date()), 0);
    const targetMinutes = Math.round(region.weeklyHours * 60);
    return {
        weeklyTotal: `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`,
        targetPercentage: targetMinutes ? Math.min(Math.round((totalMinutes / targetMinutes) * 100), 100) : 0,
        totalMinutes,
        targetMinutes,
    };
}

// ---------- One week: worked beside scheduled ----------

export type DayException = "MISSED" | "LATE" | "SHORT" | "EXTRA" | "AUTO_CLOSED";

/** What needs a look on one day. Only finished days can be missed or short. */
export function dayExceptions(d: { past: boolean; scheduledMinutes: number; workedMinutes: number; shiftStart: Date | null; firstLogin: Date | null; autoClosed: boolean }): DayException[] {
    const out: DayException[] = [];
    if (d.scheduledMinutes > 0) {
        if (!d.firstLogin) {
            if (d.past) out.push("MISSED");
        } else {
            if (d.shiftStart && d.firstLogin.getTime() > d.shiftStart.getTime() + LATE_AFTER * MINUTE) out.push("LATE");
            if (d.past && d.workedMinutes < d.scheduledMinutes - SHORT_BY) out.push("SHORT");
        }
    } else if (d.firstLogin) out.push("EXTRA");
    if (d.autoClosed) out.push("AUTO_CLOSED");
    return out;
}

type PlannedDay = { scheduled: boolean; away: boolean; shift: { name: string; start: Date; end: Date; minutes: number } | null };

/**
 * What published rotas say about each of the person's own days. Shift times are in the
 * team's timezone, so a late shift can fall on the next day for someone further east.
 * A day no rota covers is absent.
 */
async function rotaDays(userId: string, days: string[], timezone: string, orgTimezone: string): Promise<Map<string, PlannedDay>> {
    const members = await prisma.teamMember.findMany({ where: { userId, teamId: { not: null } }, select: { id: true, teamId: true, team: { select: { timezone: true } } } });
    const out = new Map<string, PlannedDay>();
    if (!members.length) return out;
    const from = addDay(days[0], -1), to = addDay(days[days.length - 1], 1);
    const shifts = new Map((await prisma.shift.findMany({ where: { teamId: { in: members.map(m => m.teamId!) } } })).map(s => [s.id, s]));
    const away = (await unavailabilityFor(members.map(m => m.id))).filter(u => u.source === "ROTA");
    for (const m of members) {
        const plans = await plansAround(m.teamId!, from, to);
        const plan = planFor(m.id, plans, shifts);
        for (const day of daysBetween(from, to)) {
            if (!plans.some(p => p.startDate <= day && day <= p.endDate && m.id in p.assignments)) continue;
            const s = plan(day);
            const start = s && zonedInstant(day, startMinute(s), m.team?.timezone ?? orgTimezone);
            const localDay = start ? localNow(timezone, start).day : day;
            const isAway = isUnavailableOn(away, m.id, day);
            if (s && start && !isAway) {
                const minutes = shiftMinutes(s);
                out.set(localDay, { scheduled: true, away: false, shift: { name: s.name, start, end: new Date(start.getTime() + minutes * MINUTE), minutes } });
            } else if (!out.get(localDay)?.shift) out.set(localDay, { scheduled: false, away: isAway, shift: null });
        }
    }
    return out;
}

/** A person's week in their own timezone: each day's sessions, planned hours and anything that doesn't match. */
export async function attendanceWeek(actor: SessionUser, requestedUserId: string | null, requestedDay: string | null, now = new Date()) {
    const userId = requestedUserId ?? actor.id;
    if (!(await canActOnUser(actor, userId))) throw new HttpError(403, "You can only view your own attendance or your reports'.");
    if (requestedDay) parseDay(requestedDay);
    const person = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, profile: { select: { dateOfJoining: true } } } });
    if (!person) throw new HttpError(404, "Employee not found.");

    const [region, org] = await Promise.all([regionForUser(userId), orgRegion()]);
    const today = localNow(region.timezone, now).day;
    const days = weekOf(requestedDay ?? today, region.weekStart);
    const first = new Date(`${days[0]}T00:00:00Z`), last = new Date(`${days[6]}T00:00:00Z`);
    const [logs, open, off, leave, rota] = await Promise.all([
        prisma.attendanceLog.findMany({
            where: { userId, loginTime: { gte: zonedInstant(days[0], 0, region.timezone), lt: zonedInstant(addDay(days[6], 1), 0, region.timezone) } },
            select: { id: true, loginTime: true, logoutTime: true, isWfh: true, status: true, source: true },
            orderBy: { loginTime: "asc" },
        }),
        prisma.attendanceLog.findFirst({ where: { userId, logoutTime: null }, select: { id: true, loginTime: true, isWfh: true }, orderBy: { loginTime: "desc" } }),
        offDaysFor([userId], first, last),
        prisma.leaveRequest.findMany({ where: { userId, status: "APPROVED", startDate: { lte: last }, endDate: { gte: first } }, select: { startDate: true, endDate: true, isHalfDay: true } }),
        rotaDays(userId, days, region.timezone, org.timezone),
    ]);
    const offDays = off.get(userId) ?? new Set<string>();
    const joined = person.profile ? localNow(region.timezone, person.profile.dateOfJoining).day : null;

    const rows = days.map(day => {
        const sessions = logs.filter(l => localNow(region.timezone, l.loginTime).day === day);
        const workedMinutes = sessions.reduce((sum, l) => sum + minutesBetween(l.loginTime, l.logoutTime ?? now), 0);
        const booked = leave.find(l => l.startDate.toISOString().slice(0, 10) <= day && day <= l.endDate.toISOString().slice(0, 10));
        const planned = rota.get(day);
        // A day off that is normally worked is a public holiday; the rota doesn't know about those.
        const holiday = offDays.has(day) && region.workDays.includes(weekday(day));
        const works = !holiday && (planned ? planned.scheduled : !offDays.has(day)) && !(joined && day < joined);
        const full = !works ? 0 : planned?.shift?.minutes ?? dailyMinutes(region);
        const scheduledMinutes = booked ? (booked.isHalfDay ? Math.round(full / 2) : 0) : full;
        const shift = scheduledMinutes && planned?.shift ? { name: planned.shift.name, start: planned.shift.start, end: planned.shift.end } : null;
        return {
            day,
            scheduledMinutes,
            workedMinutes,
            shift,
            off: holiday ? ("HOLIDAY" as const) : booked && (works || region.workDays.includes(weekday(day))) ? ("LEAVE" as const) : planned?.away ? ("AWAY" as const) : works ? null : ("DAY_OFF" as const),
            exceptions: dayExceptions({
                past: day < today,
                scheduledMinutes,
                workedMinutes,
                shiftStart: booked?.isHalfDay ? null : shift?.start ?? null,
                firstLogin: sessions[0]?.loginTime ?? null,
                autoClosed: sessions.some(l => l.status === "AUTO_LOGOUT"),
            }),
            sessions,
        };
    });
    return {
        person: { id: person.id, name: person.name ?? person.email },
        timezone: region.timezone,
        today,
        days: rows,
        workedMinutes: rows.reduce((s, d) => s + d.workedMinutes, 0),
        scheduledMinutes: rows.reduce((s, d) => s + d.scheduledMinutes, 0),
        dailyMinutes: dailyMinutes(region),
        open,
    };
}

// ---------- Lists ----------

const latestLogin = sortedBy({ field: "loginTime", dir: "desc", kind: "date" });

/** Every log the actor may see (self, reports, or everyone for HR/ADMIN); defaults to the last 7 days. */
export async function listTeamLogs(actor: SessionUser, range: DateRange, page: PageInput = {}) {
    const where = { ...scopeByUser(actor), ...(range.start || range.end ? rangeWhere(range) : { loginTime: { gte: new Date(Date.now() - 7 * DAY) } }) };
    const [region, { items, nextCursor }] = await Promise.all([
        orgRegion(),
        latestLogin.page(page, q => prisma.attendanceLog.findMany({
            where: { AND: [where, q.after] },
            omit: { latitude: true, longitude: true, accuracy: true, logoutLatitude: true, logoutLongitude: true },
            include: { user: USER_WITH_ZONE },
            orderBy: q.orderBy,
            take: q.take,
        })),
    ]);
    return { logs: withTimezone(items, region.timezone), nextCursor, metrics: null };
}

/** One person's logs in range. The first page adds an open session from outside the range, and the weekly metrics. */
export async function listPersonLogs(actor: SessionUser, requestedUserId: string | null, range: DateRange, page: PageInput = {}) {
    const targetId = requestedUserId ?? actor.id;
    if (!(await canActOnUser(actor, targetId))) throw new HttpError(403, "You can only view your own attendance or your reports'.");
    const inRange = rangeWhere(range);
    const { items: logs, nextCursor } = await latestLogin.page(page, q => prisma.attendanceLog.findMany({
        where: { AND: [{ userId: targetId, ...inRange }, q.after] },
        include: { user: USER_SELECT },
        orderBy: q.orderBy,
        take: q.take,
    }));
    if (page.cursor) return { logs, nextCursor, metrics: null };
    if ((range.start || range.end) && !logs.some(l => !l.logoutTime)) {
        const open = await prisma.attendanceLog.findFirst({ where: { userId: targetId, logoutTime: null, NOT: inRange }, include: { user: USER_SELECT } });
        if (open) logs.unshift(open);
    }
    return { logs, nextCursor, metrics: await weeklyMetrics(targetId, range.start ?? new Date()) };
}

export async function getLog(actor: SessionUser, id: string) {
    const log = await prisma.attendanceLog.findUnique({ where: { id } });
    if (!log) throw new HttpError(404, "Attendance log not found.");
    if (!(await canActOnUser(actor, log.userId))) throw new HttpError(403, "You can only view your own attendance or your reports'.");
    return log;
}

/** Corrections of one person, or of everyone the actor may see. `waiting` keeps those the actor has still to decide. `total` counts every page. */
export async function listRegularizations(actor: SessionUser, { userId, waiting }: { userId?: string | null; waiting?: boolean }, page: PageInput = {}) {
    if (userId && !(await canActOnUser(actor, userId))) throw new HttpError(403, "You can only view your own corrections or your reports'.");
    const where = { AND: [userId ? { userId } : scopeByUser(actor), waiting ? { status: "PENDING", userId: { not: actor.id } } : {}] };
    const [region, { items, nextCursor }, total] = await Promise.all([
        orgRegion(),
        newestFirst.page(page, q => prisma.attendanceRequest.findMany({
            where: { AND: [where, q.after] },
            include: { user: USER_WITH_ZONE, approver: { select: { name: true } } },
            orderBy: q.orderBy,
            take: q.take,
        })),
        prisma.attendanceRequest.count({ where }),
    ]);
    return { items: withTimezone(items, region.timezone), nextCursor, total };
}

// ---------- Settings ----------

export type AttendanceSettingsPatch = {
    geofencingEnabled?: boolean; officeLat?: number | null; officeLng?: number | null; allowedRadius?: number;
    wfhAllowed?: boolean; maxAccuracyMeters?: number; autoLogoutHours?: number; autoLogoutOutOfRange?: boolean;
};

/** The office check needs somewhere to check against, so it can't be turned on without one or left on when the last is removed. */
export async function updateAttendanceSettings(actor: SessionUser, patch: AttendanceSettingsPatch) {
    const current = await getAttendanceSettings();
    const next = { ...current, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as typeof current;
    if ((next.officeLat === null) !== (next.officeLng === null)) throw new HttpError(400, "Enter both the latitude and the longitude of the office.");
    if (next.geofencingEnabled && next.officeLat === null && !(await prisma.location.count({ where: { officeLat: { not: null } } }))) {
        throw new HttpError(400, patch.geofencingEnabled ? "Set the office location before turning on the office check." : "Turn off the office check before removing the office location.");
    }
    return prisma.$transaction(async tx => {
        // Two admins saving at once could otherwise leave the check on with no location.
        const changed = await tx.attendanceSettings.updateMany({ where: { id: current.id, updatedAt: current.updatedAt }, data: patch });
        if (changed.count === 0) throw new HttpError(409, "Someone else just changed these settings. Reload and try again.");
        await audit(tx, actor.id, "attendance.settings_updated", "AttendanceSettings", current.id, JSON.parse(JSON.stringify(patch)));
        return tx.attendanceSettings.findUniqueOrThrow({ where: { id: current.id } });
    });
}

