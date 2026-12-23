import { Prisma, type Shift, type TeamMember } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit, notify, type Db } from "@/lib/activity";
import { HttpError, type SessionUser } from "@/lib/api";
import { localNow } from "@/lib/region";
import { assertManage, assertView, canManageTeam, myMemberIds, visibleTeamIds } from "./access";
import { isUnavailableOn, unavailabilityFor } from "./setup";
import { emitRotaEvent } from "./events";
import { regionForUser } from "../region";
import { addDay, daysBetween, weekday } from "./guard";
import { guardNotes, limitsOf, toPlan, PLAN_INCLUDE, type GuardNote } from "./plans";
import { coverageWarnings, generateAssignments, weekendRotation, type Assignments, type RotaWarning } from "./engine";

export type SwapLog = { memberId1: string; memberId2: string; neutralized: boolean; at?: string; byId?: string; requestId?: string };
export type MemberSnapshot = { id: string; name: string; email: string; userId: string | null; fixedShiftId: string | null };
export type Adhoc = Record<string, Record<string, boolean>>;

const json = (v: unknown) => v as Prisma.InputJsonValue;
const asArray = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const asRecord = <T,>(v: unknown): Record<string, T> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, T>) : {});
const snapshotOf = (m: TeamMember): MemberSnapshot => ({ id: m.id, name: m.name, email: m.email, userId: m.userId, fixedShiftId: m.fixedShiftId });
const engineShift = (s: Shift) => ({ id: s.id, name: s.name, sequence: s.sequence, isExtreme: s.isExtreme, minTeam: s.minTeam, maxTeam: s.maxTeam });

/** Seven-day blocks from the first day of the rota, used by support duty and exports. */
export function weeksOf(startDate: string, endDate: string) {
    const end = endDate.slice(0, 10);
    const weeks: { index: number; start: string; end: string }[] = [];
    for (let start = startDate.slice(0, 10); start <= end; start = addDay(start, 7)) {
        const last = addDay(start, 6);
        weeks.push({ index: weeks.length, start, end: last > end ? end : last });
    }
    return weeks;
}

const coverDatesOf = (startDate: string, endDate: string, coverDays: number[]) => daysBetween(startDate.slice(0, 10), endDate.slice(0, 10)).filter(d => coverDays.includes(weekday(d)));

async function loadRota(id: string) {
    const rota = await prisma.rotaGeneration.findUnique({ where: { id }, include: { weekendRotas: { orderBy: { date: "asc" } } } });
    if (!rota) throw new HttpError(404, "Rota not found.");
    return rota;
}

/** Full rota as the UI needs it, with roster snapshot, weeks and live coverage warnings. */
function present(rota: Awaited<ReturnType<typeof loadRota>>, shifts: Shift[], canManage: boolean) {
    const members = asArray<MemberSnapshot>(rota.teamMembersAtGeneration);
    const assignments = asRecord<string | null>(rota.assignments);
    return {
        id: rota.id,
        teamId: rota.teamId,
        status: rota.status,
        version: rota.version,
        startDate: rota.startDate.slice(0, 10),
        endDate: rota.endDate.slice(0, 10),
        workDays: rota.workDays,
        coverDays: rota.coverDays,
        publishedAt: rota.publishedAt,
        createdAt: rota.createdAt,
        updatedAt: rota.updatedAt,
        members,
        assignments,
        manualOverrides: asArray<string>(rota.manualOverrides),
        swaps: asArray<SwapLog>(rota.manualSwaps),
        weekendSwaps: asArray<SwapLog>(rota.manualWeekendSwaps),
        comments: asRecord<string>(rota.comments),
        adhoc: asRecord<Record<string, boolean>>(rota.adhoc) as Adhoc,
        weeks: weeksOf(rota.startDate, rota.endDate),
        weekend: rota.weekendRotas.map(w => ({ id: w.id, date: w.date.slice(0, 10), memberId: w.memberId })),
        warnings: [
            ...asArray<RotaWarning>(rota.warnings).filter(w => w.code === "ON_LEAVE" || w.code === "EXTREME_BACK_TO_BACK"),
            ...coverageWarnings(assignments, shifts.map(engineShift)),
        ],
        canManage,
    };
}

// ---------- Board ----------

/** Everything the scheduling screens need for one team, scoped to what the actor may see. */
export async function board(actor: SessionUser, teamId?: string | null) {
    const ids = await visibleTeamIds(actor);
    const teams = await prisma.team.findMany({ where: ids ? { id: { in: ids } } : {}, orderBy: { name: "asc" }, select: { id: true, name: true, pmId: true, timezone: true, workDays: true, coverDays: true, limits: true } });
    const team = teams.find(t => t.id === teamId) ?? teams[0] ?? null;
    if (!team) return { teams: [], team: null, canManage: false, members: [], shifts: [], rotas: [], unavailability: [], managers: [] };
    const canManage = await canManageTeam(actor, team.id);
    const [members, shifts, rotas, managers] = await Promise.all([
        prisma.teamMember.findMany({ where: { teamId: team.id }, orderBy: { name: "asc" } }),
        prisma.shift.findMany({ where: { teamId: team.id }, orderBy: { sequence: "asc" } }),
        prisma.rotaGeneration.findMany({
            where: { teamId: team.id, ...(canManage ? {} : { status: "PUBLISHED" }) },
            orderBy: { startDate: "desc" },
            select: { id: true, startDate: true, endDate: true, status: true, publishedAt: true, createdAt: true },
        }),
        canManage ? prisma.user.findMany({ where: { role: { in: ["ADMIN", "HR", "PM"] }, isActive: true }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    ]);
    return {
        teams,
        team,
        canManage,
        members,
        shifts,
        rotas: rotas.map(r => ({ ...r, startDate: r.startDate.slice(0, 10), endDate: r.endDate.slice(0, 10) })),
        unavailability: await unavailabilityFor(members.map(m => m.id)),
        managers,
    };
}

export async function getRota(actor: SessionUser, id: string) {
    const rota = await loadRota(id);
    await assertView(actor, rota.teamId);
    const canManage = await canManageTeam(actor, rota.teamId);
    if (rota.status === "DRAFT" && !canManage) throw new HttpError(404, "Rota not found.");
    const [shifts, planned] = await Promise.all([
        prisma.shift.findMany({ where: { teamId: rota.teamId }, orderBy: { sequence: "asc" } }),
        prisma.rotaGeneration.findUniqueOrThrow({ where: { id }, include: PLAN_INCLUDE }),
    ]);
    const view = present(rota, shifts, canManage);
    // Someone's hours and rest are for their manager, not the whole team.
    return { ...view, guard: canManage ? await guardNotes(rota.teamId, toPlan(planned), view.members, shifts) : [] };
}

// ---------- Generation ----------

export type GenerateOptions = { teamId: string; startDate: string; weeks: number; seed?: string; mode: "preview" | "draft" | "publish" };

async function buildRota(opts: GenerateOptions) {
    const startDate = opts.startDate.slice(0, 10);
    const endDate = addDay(startDate, opts.weeks * 7 - 1);
    const [team, members, shifts, history, overlapping] = await Promise.all([
        prisma.team.findUniqueOrThrow({ where: { id: opts.teamId } }),
        prisma.teamMember.findMany({ where: { teamId: opts.teamId }, orderBy: { name: "asc" } }),
        prisma.shift.findMany({ where: { teamId: opts.teamId }, orderBy: { sequence: "asc" } }),
        prisma.rotaGeneration.findMany({
            where: { teamId: opts.teamId, status: "PUBLISHED", startDate: { lt: startDate } },
            orderBy: { startDate: "desc" },
            take: 12,
            include: { weekendRotas: { orderBy: { date: "desc" }, take: 1 } },
        }),
        prisma.rotaGeneration.findFirst({ where: { teamId: opts.teamId, startDate: { lte: `${endDate}~` }, endDate: { gte: startDate } }, select: { id: true, startDate: true, endDate: true } }),
    ]);
    if (members.length === 0) throw new HttpError(400, "This team has no members yet. Add people first.");
    if (shifts.length === 0) throw new HttpError(400, "This team has no shifts yet. Add shifts first.");

    const unavailability = await unavailabilityFor(members.map(m => m.id));
    const unavailable = new Set(members.filter(m => isUnavailableOn(unavailability, m.id, startDate)).map(m => m.id));
    const seed = opts.seed || `${opts.teamId}:${startDate}`;
    const { assignments, warnings } = generateAssignments({
        members: members.map(m => ({ id: m.id, name: m.name, fixedShiftId: m.fixedShiftId })),
        shifts: shifts.map(engineShift),
        history: history.map(h => ({ startDate: h.startDate, assignments: asRecord<string | null>(h.assignments) })),
        unavailable,
        seed,
    });

    const flexibleIds = members.filter(m => !m.fixedShiftId).map(m => m.id);
    const lastWeekendMember = history.find(h => h.weekendRotas.length)?.weekendRotas[0]?.memberId ?? null;
    const weekend = weekendRotation(coverDatesOf(startDate, endDate, team.coverDays), flexibleIds, lastWeekendMember, (id, d) => isUnavailableOn(unavailability, id, d));

    return { team, startDate, endDate, seed, members, shifts, assignments, warnings, weekend, overlapping };
}

/** Preview runs the engine without saving. Draft saves privately; publish also notifies everyone. */
export async function generateRota(actor: SessionUser, opts: GenerateOptions) {
    await assertManage(actor, opts.teamId);
    if (opts.weeks < 1 || opts.weeks > 8) throw new HttpError(400, "A rota covers 1 to 8 weeks.");
    const built = await buildRota(opts);
    const guard = await guardNotes(opts.teamId, { startDate: built.startDate, endDate: built.endDate, workDays: built.team.workDays, assignments: built.assignments, weekend: built.weekend, covers: [] }, built.members, built.shifts);
    if (opts.mode === "preview") {
        return {
            preview: true,
            seed: built.seed,
            startDate: built.startDate,
            endDate: built.endDate,
            assignments: built.assignments,
            warnings: built.warnings,
            weekend: built.weekend,
            overlapping: built.overlapping,
            guard,
        };
    }
    if (built.overlapping) {
        throw new HttpError(409, `This team already has a rota for ${built.overlapping.startDate.slice(0, 10)} to ${built.overlapping.endDate.slice(0, 10)}. Delete it or pick another start date.`);
    }
    const publish = opts.mode === "publish";
    if (publish) await assertWithinLimits(built.team, guard);
    const rota = await prisma.$transaction(async tx => {
        const created = await tx.rotaGeneration.create({
            data: {
                teamId: opts.teamId,
                startDate: built.startDate,
                endDate: built.endDate,
                workDays: built.team.workDays,
                coverDays: built.team.coverDays,
                assignments: json(built.assignments),
                teamMembersAtGeneration: json(built.members.map(snapshotOf)),
                manualOverrides: [],
                manualSwaps: [],
                manualWeekendSwaps: [],
                comments: {},
                adhoc: {},
                warnings: json(built.warnings),
                status: publish ? "PUBLISHED" : "DRAFT",
                publishedAt: publish ? new Date() : null,
                createdById: actor.id,
            },
        });
        if (built.weekend.length) {
            await tx.weekendRota.createMany({ data: built.weekend.map(w => ({ ...w, generationId: created.id })) });
        }
        await audit(tx, actor.id, publish ? "rota.published" : "rota.drafted", "RotaGeneration", created.id, { startDate: built.startDate, weeks: opts.weeks });
        if (publish) {
            await emitRotaEvent("rota.published", created, actor, tx);
            await notifyRoster(tx, built.members, `New rota published`, `Your shifts for ${built.startDate} to ${built.endDate} are out.`);
        }
        return created;
    });
    return getRota(actor, rota.id);
}

/** Only teams that chose to block are stopped. Everyone else sees the same notes as warnings. */
async function assertWithinLimits(team: { limits: unknown }, notes: GuardNote[]) {
    if (!notes.length || !(await limitsOf(team)).block) return;
    const [first] = notes;
    throw new HttpError(409, `Not published: ${first.memberName} would have ${first.text}${notes.length > 1 ? `, and ${notes.length - 1} more to fix` : ""}. This team doesn't publish rotas that break its hours and rest limits.`);
}

async function notifyRoster(db: Db, members: { userId: string | null }[], title: string, body: string) {
    for (const m of members) if (m.userId) await notify(db, m.userId, title, body, "info");
}

export async function publishRota(actor: SessionUser, id: string) {
    const rota = await loadRota(id);
    await assertManage(actor, rota.teamId);
    if (rota.status === "PUBLISHED") return getRota(actor, id);
    const team = await prisma.team.findUniqueOrThrow({ where: { id: rota.teamId } });
    await assertWithinLimits(team, (await getRota(actor, id)).guard);
    await prisma.$transaction(async tx => {
        // Two clicks, or two managers, must not tell everyone twice. The version guards against an edit since the check.
        const { count } = await tx.rotaGeneration.updateMany({ where: { id, status: "DRAFT", version: rota.version }, data: { status: "PUBLISHED", publishedAt: new Date() } });
        if (count === 0) throw new HttpError(409, "This rota was just changed or published. Reload to see it.");
        const updated = await tx.rotaGeneration.findUniqueOrThrow({ where: { id } });
        await emitRotaEvent("rota.published", updated, actor, tx);
        await notifyRoster(tx, asArray<MemberSnapshot>(rota.teamMembersAtGeneration), "New rota published", `Your shifts for ${rota.startDate.slice(0, 10)} to ${rota.endDate.slice(0, 10)} are out.`);
        await audit(tx, actor.id, "rota.published", "RotaGeneration", id);
    });
    return getRota(actor, id);
}

export async function deleteRota(actor: SessionUser, id: string) {
    const rota = await loadRota(id);
    await assertManage(actor, rota.teamId);
    await prisma.$transaction(async tx => {
        await emitRotaEvent("rota.deleted", rota, actor, tx);
        await tx.rotaGeneration.delete({ where: { id } });
        await audit(tx, actor.id, "rota.deleted", "RotaGeneration", id);
    });
}

// ---------- Edits ----------

/**
 * Saves changes only if nobody else changed the rota since it was read. Assignments, swaps and
 * notes are JSON, so writing over a newer version would silently drop the other person's edit.
 */
async function saveRota(tx: Db, rota: { id: string; version: number }, data: Prisma.RotaGenerationUpdateManyMutationInput) {
    const { count } = await tx.rotaGeneration.updateMany({ where: { id: rota.id, version: rota.version }, data: { ...data, version: { increment: 1 } } });
    if (count === 0) throw new HttpError(409, "Someone else just changed this rota. Reload to see their changes, then try again.");
    return tx.rotaGeneration.findUniqueOrThrow({ where: { id: rota.id } });
}

export type RotaPatch = { assignments?: Assignments; comments?: Record<string, string>; adhoc?: Adhoc; version?: number };

/** Manual edits. Changed people are marked as overrides so the history shows what the engine did not choose. */
export async function updateRota(actor: SessionUser, id: string, patch: RotaPatch) {
    const rota = await loadRota(id);
    await assertManage(actor, rota.teamId);
    if (patch.version !== undefined && patch.version !== rota.version) throw new HttpError(409, "Someone else just changed this rota. Reload to see their changes, then try again.");
    const shifts = await prisma.shift.findMany({ where: { teamId: rota.teamId } });
    const roster = new Set(asArray<MemberSnapshot>(rota.teamMembersAtGeneration).map(m => m.id));
    const shiftIds = new Set(shifts.map(s => s.id));
    const data: Prisma.RotaGenerationUpdateManyMutationInput = {};
    let assignmentsChanged = false;

    if (patch.assignments) {
        const before = asRecord<string | null>(rota.assignments);
        const next = { ...before };
        const overrides = new Set(asArray<string>(rota.manualOverrides));
        for (const [memberId, shiftId] of Object.entries(patch.assignments)) {
            if (!roster.has(memberId)) throw new HttpError(400, "That person is not on this rota.");
            if (shiftId && !shiftIds.has(shiftId)) throw new HttpError(400, "That shift does not belong to this team.");
            if ((before[memberId] ?? null) !== (shiftId ?? null)) {
                overrides.add(memberId);
                assignmentsChanged = true;
            }
            next[memberId] = shiftId ?? null;
        }
        data.assignments = json(next);
        data.manualOverrides = json([...overrides]);
    }
    if (patch.comments) data.comments = json({ ...asRecord<string>(rota.comments), ...patch.comments });
    if (patch.adhoc) data.adhoc = json(patch.adhoc);

    await prisma.$transaction(async tx => {
        const u = await saveRota(tx, rota, data);
        if (assignmentsChanged) {
            await emitRotaEvent("rota.updated", u, actor, tx);
            await audit(tx, actor.id, "rota.edited", "RotaGeneration", id, { members: Object.keys(patch.assignments!) });
        }
    });
    return getRota(actor, id);
}

type SwapInput = { kind: "SHIFT" | "WEEKEND"; memberId1: string; memberId2: string; requestId?: string };

/** Applies a swap inside the caller's transaction, reading the rota there so it never works from stale data. */
export async function applySwap(tx: Db, actor: SessionUser, id: string, input: SwapInput) {
    if (input.memberId1 === input.memberId2) throw new HttpError(400, "Pick two different people.");
    const rota = await tx.rotaGeneration.findUnique({ where: { id }, include: { weekendRotas: true } });
    if (!rota) throw new HttpError(404, "Rota not found.");
    const roster = new Set(asArray<MemberSnapshot>(rota.teamMembersAtGeneration).map(m => m.id));
    if (!roster.has(input.memberId1) || !roster.has(input.memberId2)) throw new HttpError(400, "Both people must be on this rota.");
    const entry: SwapLog = { memberId1: input.memberId1, memberId2: input.memberId2, neutralized: false, at: new Date().toISOString(), byId: actor.id, requestId: input.requestId };

    if (input.kind === "SHIFT") {
        const a = asRecord<string | null>(rota.assignments);
        const next = { ...a, [input.memberId1]: a[input.memberId2] ?? null, [input.memberId2]: a[input.memberId1] ?? null };
        const overrides = new Set([...asArray<string>(rota.manualOverrides), input.memberId1, input.memberId2]);
        const u = await saveRota(tx, rota, { assignments: json(next), manualOverrides: json([...overrides]), manualSwaps: json([...asArray<SwapLog>(rota.manualSwaps), entry]) });
        await emitRotaEvent("rota.updated", u, actor, tx);
    } else {
        const mine = rota.weekendRotas.filter(w => w.memberId === input.memberId1).map(w => w.id);
        const theirs = rota.weekendRotas.filter(w => w.memberId === input.memberId2).map(w => w.id);
        if (!mine.length && !theirs.length) throw new HttpError(400, "Neither person has weekend cover in this rota.");
        await tx.weekendRota.updateMany({ where: { id: { in: mine } }, data: { memberId: input.memberId2 } });
        await tx.weekendRota.updateMany({ where: { id: { in: theirs } }, data: { memberId: input.memberId1 } });
        await saveRota(tx, rota, { manualWeekendSwaps: json([...asArray<SwapLog>(rota.manualWeekendSwaps), entry]) });
    }
    await audit(tx, actor.id, input.kind === "SHIFT" ? "rota.swapped" : "rota.weekend_swapped", "RotaGeneration", id, { a: input.memberId1, b: input.memberId2 });
}

/** A manager swaps two people's shifts (or all their weekend dates) directly. */
export async function swap(actor: SessionUser, id: string, input: SwapInput) {
    const rota = await loadRota(id);
    await assertManage(actor, rota.teamId);
    await prisma.$transaction(tx => applySwap(tx, actor, id, input));
    return getRota(actor, id);
}

/** Marks a swap as paid back (or not), so the matrix can show who still owes a shift. */
export async function settleSwap(actor: SessionUser, id: string, input: { kind: "SHIFT" | "WEEKEND"; index: number; settled: boolean }) {
    const rota = await loadRota(id);
    await assertManage(actor, rota.teamId);
    const key = input.kind === "SHIFT" ? "manualSwaps" : "manualWeekendSwaps";
    const list = asArray<SwapLog>(rota[key]);
    if (!list[input.index]) throw new HttpError(404, "Swap not found.");
    list[input.index] = { ...list[input.index], neutralized: input.settled };
    await saveRota(prisma, rota, { [key]: json(list) });
    return getRota(actor, id);
}

/** Reassign one weekend date to someone else. */
export async function setWeekendCover(actor: SessionUser, id: string, input: { date: string; memberId: string }) {
    const rota = await loadRota(id);
    await assertManage(actor, rota.teamId);
    const roster = new Set(asArray<MemberSnapshot>(rota.teamMembersAtGeneration).map(m => m.id));
    if (!roster.has(input.memberId)) throw new HttpError(400, "That person is not on this rota.");
    const row = rota.weekendRotas.find(w => w.date.slice(0, 10) === input.date);
    if (row) await prisma.weekendRota.update({ where: { id: row.id }, data: { memberId: input.memberId } });
    else {
        if (!coverDatesOf(rota.startDate, rota.endDate, rota.coverDays).includes(input.date)) throw new HttpError(400, "That date isn't a cover day in this rota.");
        await prisma.weekendRota.create({ data: { generationId: id, date: input.date, memberId: input.memberId } });
    }
    return getRota(actor, id);
}

// ---------- People's own view ----------

/** The signed-in person's upcoming shifts and weekend cover across all their teams. */
export async function mySchedule(actor: SessionUser) {
    const memberIds = await myMemberIds(actor);
    if (!memberIds.length) return { shifts: [], weekends: [] };
    const today = localNow((await regionForUser(actor.id)).timezone).day;
    const members = await prisma.teamMember.findMany({ where: { id: { in: memberIds } }, select: { id: true, teamId: true } });
    const teamIds = [...new Set(members.map(m => m.teamId).filter(Boolean))] as string[];
    const [rotas, shifts, teams] = await Promise.all([
        prisma.rotaGeneration.findMany({
            where: { teamId: { in: teamIds }, status: "PUBLISHED", endDate: { gte: today } },
            orderBy: { startDate: "asc" },
            take: 6,
            include: { weekendRotas: true },
        }),
        prisma.shift.findMany({ where: { teamId: { in: teamIds } } }),
        prisma.team.findMany({ where: { id: { in: teamIds } }, select: { id: true, name: true } }),
    ]);
    const shiftById = new Map(shifts.map(s => [s.id, s]));
    const teamName = new Map(teams.map(t => [t.id, t.name]));
    return {
        shifts: rotas.flatMap(r => {
            const a = asRecord<string | null>(r.assignments);
            return memberIds.filter(m => m in a).map(m => {
                const s = a[m] ? shiftById.get(a[m]!) : undefined;
                return { rotaId: r.id, team: teamName.get(r.teamId) ?? "", startDate: r.startDate.slice(0, 10), endDate: r.endDate.slice(0, 10), shift: s ? { name: s.name, startTime: s.startTime, endTime: s.endTime, color: s.color, isExtreme: s.isExtreme } : null };
            });
        }),
        weekends: rotas.flatMap(r => r.weekendRotas.filter(w => memberIds.includes(w.memberId) && w.date.slice(0, 10) >= today).map(w => ({ rotaId: r.id, team: teamName.get(r.teamId) ?? "", date: w.date.slice(0, 10) }))),
    };
}

// ---------- Export ----------

export async function rotaCsv(actor: SessionUser, id: string) {
    const r = await getRota(actor, id);
    const shifts = new Map((await prisma.shift.findMany({ where: { teamId: r.teamId } })).map(s => [s.id, s]));
    // A name starting with = or @ would run as a formula in a spreadsheet.
    const esc = (v: string) => { const t = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const head = ["Member", "Email", "Shift", "Time", "Weekend cover", ...r.weeks.map(w => `Support wk ${w.index + 1}`), "Note"];
    const rows = r.members.map(m => {
        const s = r.assignments[m.id] ? shifts.get(r.assignments[m.id]!) : undefined;
        return [
            m.name, m.email, s?.name ?? "Off / leave", s ? `${s.startTime}-${s.endTime}` : "",
            r.weekend.filter(w => w.memberId === m.id).map(w => w.date).join(" "),
            ...r.weeks.map(w => (r.adhoc[m.id]?.[String(w.index)] ? "Yes" : "")),
            r.comments[m.id] ?? "",
        ];
    });
    return [head, ...rows].map(row => row.map(c => esc(String(c))).join(",")).join("\n");
}
