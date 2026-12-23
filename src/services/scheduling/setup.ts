import { LeaveStatus, Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/activity";
import { HttpError, isPeopleAdmin, type SessionUser } from "@/lib/api";
import { findUserIdByEmail } from "@/lib/people";
import { assertPeople } from "../shared";
import { orgRegion } from "../region";
import { assertManage } from "./access";
import type { TeamLimits } from "./plans";

export const SHIFT_COLORS = ["#4f46e5", "#0891b2", "#d97706", "#db2777", "#059669", "#7c3aed", "#dc2626", "#2563eb"];

// ---------- Teams ----------

export type TeamInput = { name: string; pmId?: string | null; timezone?: string | null; workDays?: number[]; coverDays?: number[]; limits?: Partial<Omit<TeamLimits, "weekStart">> | null };

function assertPattern(workDays: number[], coverDays: number[]) {
    if (!workDays.length) throw new HttpError(400, "Pick at least one working day.");
    if (coverDays.some(d => workDays.includes(d))) throw new HttpError(400, "A cover day has to be a day the team is otherwise off.");
}
const sorted = (days: number[]) => [...new Set(days)].sort();

export async function createTeam(actor: SessionUser, input: TeamInput) {
    if (!isPeopleAdmin(actor) && actor.role !== Role.PM) throw new HttpError(403, "Only managers can create teams.");
    // A PM's new team is always their own.
    const pmId = isPeopleAdmin(actor) ? input.pmId || null : actor.id;
    await assertPeople([pmId]);
    const workDays = sorted(input.workDays ?? (await orgRegion()).workDays);
    // The first day off after a working day: Saturday for Monday to Friday, Friday for Sunday to Thursday.
    const firstOff = [0, 1, 2, 3, 4, 5, 6].find(d => !workDays.includes(d) && workDays.includes((d + 6) % 7));
    const coverDays = sorted(input.coverDays ?? (firstOff === undefined ? [] : [firstOff]));
    assertPattern(workDays, coverDays);
    const team = await prisma.team.create({ data: { name: input.name.trim(), pmId, timezone: input.timezone || null, workDays, coverDays, limits: input.limits ?? undefined } });
    await audit(prisma, actor.id, "team.created", "Team", team.id, { name: team.name });
    return team;
}

/** Working and cover days apply to rotas made from now on. Each rota keeps the pattern it was made with. */
export async function updateTeam(actor: SessionUser, id: string, input: Partial<TeamInput>) {
    await assertManage(actor, id);
    const current = await prisma.team.findUniqueOrThrow({ where: { id } });
    if (input.pmId !== undefined && (input.pmId || null) !== current.pmId && !isPeopleAdmin(actor)) {
        throw new HttpError(403, "Only HR or an admin can change who leads a team.");
    }
    await assertPeople([input.pmId]);
    const workDays = sorted(input.workDays ?? current.workDays), coverDays = sorted(input.coverDays ?? current.coverDays);
    assertPattern(workDays, coverDays);
    const team = await prisma.team.update({
        where: { id },
        data: {
            name: input.name?.trim(), pmId: input.pmId === undefined ? undefined : input.pmId || null, workDays, coverDays,
            timezone: input.timezone === undefined ? undefined : input.timezone || null,
            limits: input.limits === undefined ? undefined : input.limits ?? Prisma.DbNull,
        },
    });
    await audit(prisma, actor.id, "team.updated", "Team", id, { fields: Object.keys(input) });
    return team;
}

/** Shifts and rotas go with the team; members stay and become unassigned. */
export async function deleteTeam(actor: SessionUser, id: string) {
    await assertManage(actor, id);
    await prisma.$transaction([
        prisma.teamMember.updateMany({ where: { teamId: id }, data: { teamId: null, fixedShiftId: null } }),
        prisma.team.delete({ where: { id } }),
    ]);
    await audit(prisma, actor.id, "team.deleted", "Team", id);
}

// ---------- Members ----------

export type MemberInput = { name: string; email: string; teamId?: string | null; fixedShiftId?: string | null };

async function assertFixedShift(teamId: string | null | undefined, fixedShiftId: string | null | undefined) {
    if (!fixedShiftId) return;
    const shift = await prisma.shift.findUnique({ where: { id: fixedShiftId }, select: { teamId: true } });
    if (!shift || shift.teamId !== teamId) throw new HttpError(400, "The fixed shift must belong to the member's team.");
}

export async function createMember(actor: SessionUser, input: MemberInput) {
    await assertManage(actor, input.teamId);
    await assertFixedShift(input.teamId, input.fixedShiftId);
    const email = input.email.trim().toLowerCase();
    if (input.teamId && (await prisma.teamMember.count({ where: { teamId: input.teamId, email } }))) {
        throw new HttpError(409, "Someone with this email is already on the team.");
    }
    return prisma.teamMember.create({
        data: { name: input.name.trim(), email, teamId: input.teamId || null, fixedShiftId: input.fixedShiftId || null, userId: await findUserIdByEmail(email) },
    });
}

export async function updateMember(actor: SessionUser, id: string, input: Partial<MemberInput>) {
    const member = await prisma.teamMember.findUnique({ where: { id } });
    if (!member) throw new HttpError(404, "Team member not found.");
    await assertManage(actor, member.teamId);
    const teamId = input.teamId === undefined ? member.teamId : input.teamId || null;
    if (teamId !== member.teamId) await assertManage(actor, teamId);
    // Moving team clears a fixed shift that belonged to the old team.
    const fixedShiftId = input.fixedShiftId !== undefined ? input.fixedShiftId || null : teamId !== member.teamId ? null : member.fixedShiftId;
    await assertFixedShift(teamId, fixedShiftId);
    const email = input.email?.trim().toLowerCase();
    return prisma.teamMember.update({
        where: { id },
        data: { name: input.name?.trim(), email, teamId, fixedShiftId, userId: email ? await findUserIdByEmail(email) : undefined },
    });
}

export async function deleteMember(actor: SessionUser, id: string) {
    const member = await prisma.teamMember.findUnique({ where: { id } });
    if (!member) throw new HttpError(404, "Team member not found.");
    await assertManage(actor, member.teamId);
    await prisma.teamMember.delete({ where: { id } });
}

// ---------- Shifts ----------

export type ShiftInput = { name: string; startTime: string; endTime: string; isExtreme: boolean; minTeam: number; maxTeam: number; color?: string; sequence?: number };

export async function createShift(actor: SessionUser, teamId: string, input: ShiftInput) {
    await assertManage(actor, teamId);
    if (input.maxTeam < input.minTeam) throw new HttpError(400, "Maximum must be at least the minimum.");
    const existing = await prisma.shift.findMany({ where: { teamId }, select: { sequence: true } });
    const sequence = input.sequence ?? Math.max(0, ...existing.map(s => s.sequence)) + 1;
    return prisma.shift.create({ data: { ...input, sequence, teamId, color: input.color ?? SHIFT_COLORS[existing.length % SHIFT_COLORS.length] } });
}

export async function updateShift(actor: SessionUser, id: string, input: Partial<ShiftInput>) {
    const shift = await prisma.shift.findUnique({ where: { id } });
    if (!shift) throw new HttpError(404, "Shift not found.");
    await assertManage(actor, shift.teamId);
    if ((input.maxTeam ?? shift.maxTeam) < (input.minTeam ?? shift.minTeam)) throw new HttpError(400, "Maximum must be at least the minimum.");
    return prisma.shift.update({ where: { id }, data: input });
}

/** Rewrites the rotation order of a team's shifts in one go. */
export async function reorderShifts(actor: SessionUser, teamId: string, orderedIds: string[]) {
    await assertManage(actor, teamId);
    const shifts = await prisma.shift.findMany({ where: { teamId }, select: { id: true } });
    if (shifts.length !== orderedIds.length || !shifts.every(s => orderedIds.includes(s.id))) {
        throw new HttpError(400, "Send every shift of the team exactly once.");
    }
    await prisma.$transaction(orderedIds.map((id, i) => prisma.shift.update({ where: { id }, data: { sequence: i + 1 } })));
}

export async function deleteShift(actor: SessionUser, id: string) {
    const shift = await prisma.shift.findUnique({ where: { id } });
    if (!shift) throw new HttpError(404, "Shift not found.");
    await assertManage(actor, shift.teamId);
    if (await prisma.teamMember.count({ where: { fixedShiftId: id } })) {
        throw new HttpError(409, "Someone has this as their fixed shift. Change their fixed shift first.");
    }
    await prisma.shift.delete({ where: { id } });
}

// ---------- Unavailability ----------

export type Unavailability = { id: string; memberId: string; startDate: string; endDate: string; type: string; source: "ROTA" | "LEAVE_REQUEST" };

/** Rota-only time off plus approved leave requests of members linked to a login. */
export async function unavailabilityFor(memberIds: string[]): Promise<Unavailability[]> {
    if (memberIds.length === 0) return [];
    const [manual, members] = await Promise.all([
        prisma.leave.findMany({ where: { memberId: { in: memberIds } }, orderBy: { startDate: "asc" } }),
        prisma.teamMember.findMany({ where: { id: { in: memberIds }, userId: { not: null } }, select: { id: true, userId: true } }),
    ]);
    const membersByUser = new Map<string, string[]>();
    for (const m of members) membersByUser.set(m.userId!, [...(membersByUser.get(m.userId!) ?? []), m.id]);
    const requests = membersByUser.size
        ? await prisma.leaveRequest.findMany({
            where: { status: LeaveStatus.APPROVED, userId: { in: [...membersByUser.keys()] }, endDate: { gte: new Date(Date.now() - 400 * 86400000) } },
        })
        : [];
    return [
        ...manual.map(l => ({ id: l.id, memberId: l.memberId, startDate: l.startDate.slice(0, 10), endDate: l.endDate.slice(0, 10), type: l.type, source: "ROTA" as const })),
        ...requests.flatMap(r => (membersByUser.get(r.userId) ?? []).map(memberId => ({
            id: `lr_${r.id}_${memberId}`, memberId, startDate: r.startDate.toISOString().slice(0, 10), endDate: r.endDate.toISOString().slice(0, 10), type: r.type, source: "LEAVE_REQUEST" as const,
        }))),
    ];
}

export const isUnavailableOn = (list: Unavailability[], memberId: string, day: string) =>
    list.some(u => u.memberId === memberId && u.startDate <= day && day <= u.endDate);

export async function addUnavailability(actor: SessionUser, input: { memberId: string; startDate: string; endDate: string; type: string }) {
    const member = await prisma.teamMember.findUnique({ where: { id: input.memberId } });
    if (!member) throw new HttpError(404, "Team member not found.");
    await assertManage(actor, member.teamId);
    if (input.endDate < input.startDate) throw new HttpError(400, "The end date is before the start date.");
    return prisma.leave.create({ data: { memberId: input.memberId, startDate: input.startDate, endDate: input.endDate, type: input.type } });
}

export async function removeUnavailability(actor: SessionUser, id: string) {
    if (id.startsWith("lr_")) throw new HttpError(409, "This comes from an approved leave request. Cancel it on the Leave page.");
    const leave = await prisma.leave.findUnique({ where: { id }, include: { member: true } });
    if (!leave) throw new HttpError(404, "Time off not found.");
    await assertManage(actor, leave.member.teamId);
    await prisma.leave.delete({ where: { id } });
}
