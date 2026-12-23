import { LeaveStatus, type LeaveRequest, type User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit, notify, type Db } from "@/lib/activity";
import { HttpError, assertCanApproveFor, canActOnUser, isManager, isPeopleAdmin, scopeByUser, type SessionUser } from "@/lib/api";
import { sortedBy, type PageInput } from "@/lib/paging";
import { formatDayRange, localNow, type Region } from "@/lib/region";
import { emitEvent, scheduleDispatch } from "@/integrations/events";
import { currentLeaveYear, leaveNames, policiesForUser, syncBalances } from "./leave-policies";
import { offDaysFor, orgRegion, regionForUser, regionsForUsers, workingDaysFor } from "./region";
import { approversFor, assertPeople, parseDay, person, ymd } from "./shared";

const OPEN = [LeaveStatus.PENDING, LeaveStatus.APPROVED];
const plural = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** Creates and corrects one person's balances for the year from the policies that apply to them. */
export async function ensureBalances(userId: string, year: number, db: Db = prisma) {
    await syncBalances(db, year, { userIds: [userId] });
}

/** Makes requests and decisions about one person take turns, so two at once can't both pass the same check. */
const takeTurns = (tx: Db, userId: string) => tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR NO KEY UPDATE`;

type WithUser = LeaveRequest & { user: Pick<User, "id" | "name" | "email">; approver?: Pick<User, "id" | "name" | "email"> | null };

async function eventData(req: WithUser, typeName: string, db: Db) {
    return {
        request: {
            id: req.id,
            type: req.type,
            typeName,
            startDate: ymd(req.startDate),
            endDate: ymd(req.endDate),
            duration: req.duration,
            isHalfDay: req.isHalfDay,
            isPaid: req.isPaid,
            reason: req.reason,
            status: req.status,
        },
        user: person(req.user),
        approver: person(req.approver ?? null),
        managers: await approversFor(req.userId, db),
    };
}

export type CreateLeaveInput = { type: string; startDate: string; endDate: string; isHalfDay?: boolean; reason?: string | null };

function readRange(startDate: string, endDate: string) {
    const start = parseDay(startDate), end = parseDay(endDate);
    if (end < start) throw new HttpError(400, "The last day is before the first day.");
    if (start.getUTCFullYear() !== end.getUTCFullYear()) throw new HttpError(400, "This crosses a year end. Send one request for each year.");
    return { start, end };
}

/** What a request would use, before it is sent. */
export async function previewLeave(actor: SessionUser, input: { startDate: string; endDate: string }) {
    const { start, end } = readRange(input.startDate, input.endDate);
    const { country } = await regionForUser(actor.id);
    const holidays = await prisma.holiday.findMany({ where: { optional: false, date: { gte: start, lte: end }, country: { in: ["", country] } }, select: { date: true, name: true }, orderBy: { date: "asc" } });
    return { ...input, days: await workingDaysFor(actor.id, start, end), holidays: holidays.map(h => ({ date: ymd(h.date), name: h.name })) };
}

export async function createLeaveRequest(actor: SessionUser, input: CreateLeaveInput) {
    const type = input.type.trim().toUpperCase();
    const policies = await policiesForUser(actor.id);
    const policy = policies.find(p => p.code === type);
    if (!policy) throw new HttpError(400, policies.length ? `Choose one of: ${policies.map(p => p.name).join(", ")}.` : "No leave is set up for your country yet. Ask HR.");

    const { start, end } = readRange(input.startDate, input.endDate);
    const year = start.getUTCFullYear();
    if (Math.abs(year - (await currentLeaveYear())) > 1) throw new HttpError(400, "Leave can be booked for last year, this year or next year.");
    const isHalfDay = !!input.isHalfDay;
    if (isHalfDay && start.getTime() !== end.getTime()) throw new HttpError(400, "A half day must start and end on the same date.");

    const days = await workingDaysFor(actor.id, start, end);
    if (days === 0) throw new HttpError(400, "You don't work on these dates. They are days off or holidays.");
    const duration = isHalfDay ? 0.5 : days;
    const isPaid = policy.paid;
    const region = await orgRegion();

    const request = await prisma.$transaction(async tx => {
        await takeTurns(tx, actor.id);
        const overlap = await tx.leaveRequest.findFirst({
            where: {
                userId: actor.id,
                status: { in: OPEN },
                startDate: { lte: end },
                endDate: { gte: start },
            },
        });
        if (overlap) throw new HttpError(409, "You already have leave requested or approved for these dates.");

        if (isPaid) {
            await ensureBalances(actor.id, year, tx);
            const balance = await tx.leaveBalance.findUnique({ where: { userId_type_year: { userId: actor.id, type, year } } });
            const pending = await tx.leaveRequest.aggregate({
                where: { userId: actor.id, type, status: LeaveStatus.PENDING, startDate: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) } },
                _sum: { duration: true },
            });
            const free = (balance?.available ?? 0) - (pending._sum.duration ?? 0);
            if (free < duration) {
                throw new HttpError(400, `Not enough ${policy.name}. You have ${plural(Math.max(0, free))} free after requests still waiting, and this needs ${duration}.`);
            }
        }

        const created = await tx.leaveRequest.create({
            data: { userId: actor.id, type, startDate: start, endDate: end, isHalfDay, duration, isPaid, reason: input.reason ?? null, status: LeaveStatus.PENDING },
            include: { user: { select: { id: true, name: true, email: true } } },
        });
        const data = await eventData(created, policy.name, tx);
        await emitEvent(tx, { type: "leave.requested", subject: { type: "LeaveRequest", id: created.id }, data, actor });
        for (const m of data.managers) {
            await notify(tx, m.id, "Leave request", `${created.user.name ?? created.user.email} asked for ${plural(duration)} of ${policy.name}, ${formatDayRange(start, end, region)}.`, "alert");
        }
        return created;
    });

    scheduleDispatch();
    return request;
}

export type LeaveDecision = "APPROVED" | "REJECTED" | "CANCELLED";
const DECIDED: Record<LeaveDecision, string> = { APPROVED: "approved", REJECTED: "declined", CANCELLED: "cancelled" };

export async function decideLeave(actor: SessionUser, requestId: string, status: LeaveDecision, opts: { origin?: string | null } = {}) {
    const request = await prisma.leaveRequest.findUnique({ where: { id: requestId }, include: { user: { select: { id: true, name: true, email: true } } } });
    if (!request) throw new HttpError(404, "Leave request not found.");

    if (status === "CANCELLED") {
        const isOwner = request.userId === actor.id;
        if (!isOwner && !isPeopleAdmin(actor)) throw new HttpError(403, "Only the requester, HR or an admin can cancel leave.");
        if (request.status !== LeaveStatus.PENDING && request.status !== LeaveStatus.APPROVED) {
            throw new HttpError(409, `This request is already ${DECIDED[request.status as LeaveDecision]}.`);
        }
        if (request.status === LeaveStatus.APPROVED && isOwner && !isPeopleAdmin(actor) && ymd(request.startDate) <= localNow((await regionForUser(actor.id)).timezone).day) {
            throw new HttpError(409, "This leave has already started. Ask HR to cancel it.");
        }
    } else {
        await assertCanApproveFor(actor, request.userId);
        if (request.status !== LeaveStatus.PENDING) throw new HttpError(409, `This request is already ${DECIDED[request.status as LeaveDecision]}.`);
    }

    const year = request.startDate.getUTCFullYear();
    const typeName = (await leaveNames([request.userId]))(request.userId, request.type);
    const region = await orgRegion();

    const updated = await prisma.$transaction(async tx => {
        await takeTurns(tx, request.userId);
        // Conditional update: a concurrent decision or a recount after a holiday change makes count 0 and we stop.
        const fromStatus = request.status;
        const changed = await tx.leaveRequest.updateMany({
            where: { id: request.id, status: fromStatus, duration: request.duration },
            data: { status, approverId: status === "CANCELLED" && request.userId === actor.id ? request.approverId : actor.id },
        });
        if (changed.count === 0) throw new HttpError(409, "This request was changed by someone else. Reload and try again.");

        if (request.isPaid && status === "APPROVED") {
            await ensureBalances(request.userId, year, tx);
            const deducted = await tx.leaveBalance.updateMany({
                where: { userId: request.userId, type: request.type, year, available: { gte: request.duration } },
                data: { used: { increment: request.duration }, available: { decrement: request.duration } },
            });
            if (deducted.count === 0) throw new HttpError(400, `${request.user.name ?? "This person"} doesn't have ${plural(request.duration)} of ${typeName} left. Decline it, or ask them to choose another kind of leave.`);
        }
        if (request.isPaid && status === "CANCELLED" && fromStatus === LeaveStatus.APPROVED) {
            await tx.leaveBalance.updateMany({
                where: { userId: request.userId, type: request.type, year },
                data: { used: { decrement: request.duration }, available: { increment: request.duration } },
            });
        }

        const fresh = await tx.leaveRequest.findUniqueOrThrow({
            where: { id: request.id },
            include: { user: { select: { id: true, name: true, email: true } }, approver: { select: { id: true, name: true, email: true } } },
        });
        const type = status === "APPROVED" ? "leave.approved" : status === "REJECTED" ? "leave.rejected" : "leave.cancelled";
        await emitEvent(tx, { type, subject: { type: "LeaveRequest", id: fresh.id }, data: await eventData(fresh, typeName, tx), actor, origin: opts.origin });
        await audit(tx, actor.id, type, "LeaveRequest", fresh.id, { from: fromStatus, to: status, duration: fresh.duration });
        if (fresh.userId !== actor.id) {
            await notify(tx, fresh.userId, `Leave ${DECIDED[status]}`, `Your ${typeName}, ${formatDayRange(fresh.startDate, fresh.endDate, region)}, was ${DECIDED[status]}.`, status === "APPROVED" ? "success" : "alert");
        }
        return fresh;
    });

    scheduleDispatch();
    return updated;
}

/**
 * Counts booked leave again after the holidays on these dates changed, and gives back or takes the
 * difference. Leave that has already ended keeps the days it was settled with. A balance can go below
 * zero here, because the leave was agreed before the holiday was removed. `region` is read before the
 * transaction, so this never waits for a second connection while holding one.
 */
export async function recountLeave(tx: Db, actor: SessionUser, dates: Date[], region: Region) {
    const today = parseDay(localNow(region.timezone).day);
    const affected = { status: { in: OPEN }, endDate: { gte: today }, OR: dates.map(d => ({ startDate: { lte: d }, endDate: { gte: d } })) };
    // Always in the same order, so two recounts at once can't each wait for the other.
    const people = [...new Set((await tx.leaveRequest.findMany({ where: affected, select: { userId: true } })).map(r => r.userId))].sort();
    const names = await leaveNames(people, tx);
    let changed = 0;
    for (const userId of people) {
        await takeTurns(tx, userId);
        for (const r of await tx.leaveRequest.findMany({ where: { ...affected, userId } })) {
            const days = await workingDaysFor(userId, r.startDate, r.endDate, tx);
            const duration = r.isHalfDay ? Math.min(days, 0.5) : days;
            if (duration === r.duration) continue;
            await tx.leaveRequest.update({ where: { id: r.id }, data: { duration } });
            if (r.isPaid && r.status === LeaveStatus.APPROVED) {
                const more = duration - r.duration;
                await tx.leaveBalance.updateMany({ where: { userId, type: r.type, year: r.startDate.getUTCFullYear() }, data: { used: { increment: more }, available: { decrement: more } } });
            }
            await audit(tx, actor.id, "leave.recounted", "LeaveRequest", r.id, { from: r.duration, to: duration });
            await notify(tx, userId, "Your leave was counted again", `The holidays changed, so your ${names(userId, r.type)}, ${formatDayRange(r.startDate, r.endDate, region)}, now uses ${plural(duration)} instead of ${r.duration}.`);
            changed++;
        }
    }
    return changed;
}

// ---------- Reading ----------

/** One person's paid leave for a year, brought up to date first. Types switched off show only if some was used. */
export async function getBalances(actor: SessionUser, userId: string, year?: number) {
    if (!(await canActOnUser(actor, userId))) throw new HttpError(403, "You can only see balances for yourself and people you manage.");
    await assertPeople([userId]);
    const wanted = year ?? (await currentLeaveYear());
    await ensureBalances(userId, wanted);
    const [rows, policies, waiting, name] = await Promise.all([
        prisma.leaveBalance.findMany({ where: { userId, year: wanted }, orderBy: { type: "asc" } }),
        policiesForUser(userId),
        prisma.leaveRequest.groupBy({ by: ["type"], where: { userId, status: LeaveStatus.PENDING, isPaid: true, startDate: { gte: new Date(Date.UTC(wanted, 0, 1)), lt: new Date(Date.UTC(wanted + 1, 0, 1)) } }, _sum: { duration: true } }),
        leaveNames([userId]),
    ]);
    const current = new Set(policies.filter(p => p.paid).map(p => p.code));
    return rows
        .filter(b => current.has(b.type) || b.used > 0)
        .map(b => ({ ...b, name: name(userId, b.type), pending: waiting.find(w => w.type === b.type)?._sum.duration ?? 0 }));
}

/** The kinds of leave the person can ask for. */
export async function myLeaveTypes(actor: SessionUser) {
    return (await policiesForUser(actor.id)).map(p => ({ code: p.code, name: p.name, paid: p.paid }));
}

/** Requests the person may see: their own, their reports', or everyone's for HR and admins. `current` keeps those waiting or approved, latest dates first, and `endsFrom` those not over by then. */
export async function listLeaveRequests(actor: SessionUser, userId: string | null, filter: { current?: boolean; endsFrom?: Date } = {}, page: PageInput = {}) {
    if (userId && !(await canActOnUser(actor, userId))) throw new HttpError(403, "You can only see requests from yourself and people you manage.");
    const where = { AND: [userId ? { userId } : scopeByUser(actor), filter.current ? { status: { in: OPEN } } : {}, filter.endsFrom ? { endDate: { gte: filter.endsFrom } } : {}] };
    const { items, nextCursor } = await sortedBy({ field: filter.current ? "startDate" : "createdAt", dir: "desc", kind: "date" }).page(page, q => prisma.leaveRequest.findMany({
        where: { AND: [where, q.after] },
        include: { user: { select: { name: true, image: true, role: true } }, approver: { select: { name: true } } },
        orderBy: q.orderBy,
        take: q.take,
    }));
    const name = await leaveNames(items.map(r => r.userId));
    return { items: items.map(r => ({ ...r, typeName: name(r.userId, r.type) })), nextCursor };
}

/** Who each person works with: the same manager, a shared rota team, their manager and their reports. */
async function teammates(userIds: string[]): Promise<Map<string, Set<string>>> {
    const select = { id: true, managerId: true, rotaMemberships: { select: { teamId: true } } } as const;
    const people = await prisma.user.findMany({ where: { id: { in: userIds } }, select });
    const teamsOf = (p: (typeof people)[number]) => p.rotaMemberships.flatMap(m => m.teamId ?? []);
    const managers = people.flatMap(p => p.managerId ?? []);
    const others = await prisma.user.findMany({
        where: { isActive: true, OR: [{ id: { in: managers } }, { managerId: { in: [...managers, ...userIds] } }, { rotaMemberships: { some: { teamId: { in: people.flatMap(teamsOf) } } } }] },
        select,
    });
    return new Map(people.map(p => {
        const teams = new Set(teamsOf(p));
        const near = others.filter(o => o.id !== p.id && (o.id === p.managerId || o.managerId === p.id || (!!p.managerId && o.managerId === p.managerId) || teamsOf(o).some(t => teams.has(t))));
        return [p.id, new Set(near.map(o => o.id))];
    }));
}

/** Requests waiting for this person's decision, soonest first, with what is left and who else on the team is away then. `total` counts every page. */
export async function listApprovals(actor: SessionUser, page: PageInput & { id?: string } = {}) {
    if (!isManager(actor)) return { items: [], nextCursor: null, total: 0 };
    const where = { status: LeaveStatus.PENDING, userId: { not: actor.id }, user: { isActive: true, ...(isPeopleAdmin(actor) ? {} : { managerId: actor.id }) }, ...(page.id ? { id: page.id } : {}) };
    const [{ items: requests, nextCursor }, total] = await Promise.all([
        sortedBy({ field: "startDate", dir: "asc", kind: "date" }).page(page, q => prisma.leaveRequest.findMany({
            where: { AND: [where, q.after] },
            include: { user: { select: { name: true, email: true, image: true } } },
            orderBy: q.orderBy,
            take: q.take,
        })),
        prisma.leaveRequest.count({ where }),
    ]);
    if (!requests.length) return { items: [], nextCursor, total };
    const ids = [...new Set(requests.map(r => r.userId))];
    const [teams, name, balances] = await Promise.all([teammates(ids), leaveNames(ids), prisma.leaveBalance.findMany({ where: { userId: { in: ids } } })]);
    const away = await prisma.leaveRequest.findMany({
        where: {
            status: { in: OPEN },
            userId: { in: [...new Set([...teams.values()].flatMap(t => [...t]))] },
            startDate: { lte: new Date(Math.max(...requests.map(r => r.endDate.getTime()))) },
            endDate: { gte: requests[0].startDate },
        },
        select: { id: true, userId: true, startDate: true, endDate: true, status: true, user: { select: { name: true, email: true } } },
        orderBy: { startDate: "asc" },
    });
    const items = requests.map(r => ({
        id: r.id, type: r.type, typeName: name(r.userId, r.type), reason: r.reason, isHalfDay: r.isHalfDay, duration: r.duration,
        startDate: ymd(r.startDate), endDate: ymd(r.endDate),
        user: { id: r.userId, name: r.user.name ?? r.user.email, image: r.user.image },
        available: r.isPaid ? balances.find(b => b.userId === r.userId && b.type === r.type && b.year === r.startDate.getUTCFullYear())?.available ?? 0 : null,
        alsoAway: away
            .filter(a => teams.get(r.userId)?.has(a.userId) && a.startDate <= r.endDate && a.endDate >= r.startDate)
            .map(a => ({ id: a.id, name: a.user.name ?? a.user.email, startDate: ymd(a.startDate), endDate: ymd(a.endDate), status: a.status })),
    }));
    return { items, nextCursor, total };
}

const TEAM_VIEW_LIMIT = 200;

/**
 * A month of absences, one row per person. It says that someone is away, never why or on what kind of
 * leave. Requests still waiting are shown only to the person and to those who can decide them.
 */
export async function teamCalendar(actor: SessionUser, input: { month?: string; everyone?: boolean }) {
    const month = input.month ?? localNow((await orgRegion()).timezone).day.slice(0, 7);
    const from = parseDay(`${month}-01`);
    const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0));
    if (input.everyone && !isPeopleAdmin(actor)) throw new HttpError(403, "Only HR and admins can see everyone at once.");
    const team = input.everyone ? null : [actor.id, ...((await teammates([actor.id])).get(actor.id) ?? [])];
    const where = { isActive: true, ...(team ? { id: { in: team } } : {}) };
    const [people, total] = await Promise.all([
        prisma.user.findMany({ where, select: { id: true, name: true, email: true, image: true, managerId: true }, orderBy: { name: "asc" }, take: TEAM_VIEW_LIMIT }),
        prisma.user.count({ where }),
    ]);
    const ids = people.map(p => p.id);
    const [regions, off, holidays, absences] = await Promise.all([
        regionsForUsers(ids),
        offDaysFor(ids, from, to),
        prisma.holiday.findMany({ where: { optional: false, date: { gte: from, lte: to } }, select: { date: true, name: true, country: true } }),
        prisma.leaveRequest.findMany({ where: { userId: { in: ids }, status: { in: OPEN }, startDate: { lte: to }, endDate: { gte: from } }, select: { id: true, userId: true, startDate: true, endDate: true, status: true, isHalfDay: true }, orderBy: { startDate: "asc" } }),
    ]);
    const seesPending = (p: { id: string; managerId: string | null }) => p.id === actor.id || isPeopleAdmin(actor) || (isManager(actor) && p.managerId === actor.id);
    return {
        month,
        notShown: total - people.length,
        people: people
            .sort((a, b) => Number(b.id === actor.id) - Number(a.id === actor.id))
            .map(p => ({
                id: p.id, name: p.name ?? p.email ?? "Someone", image: p.image, country: regions.get(p.id)!.country,
                off: [...off.get(p.id)!],
                holidays: holidays.filter(h => !h.country || h.country === regions.get(p.id)!.country).map(h => ({ date: ymd(h.date), name: h.name })),
                absences: absences.filter(a => a.userId === p.id && (a.status === LeaveStatus.APPROVED || seesPending(p))).map(a => ({ id: a.id, startDate: ymd(a.startDate), endDate: ymd(a.endDate), status: a.status, isHalfDay: a.isHalfDay })),
            })),
    };
}
