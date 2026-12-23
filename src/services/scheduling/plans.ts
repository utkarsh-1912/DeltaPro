import type { RotaGeneration, ShiftCover, WeekendRota } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { MemberSnapshot } from "./rotas";
import { orgRegion } from "../region";
import { LIMITS, addDay, checkPlan, daysBetween, describeFinding, planFor, type Limits, type RotaPlan, type ShiftTimes } from "./guard";

type Loaded = RotaGeneration & { weekendRotas: WeekendRota[]; covers: ShiftCover[] };
export const PLAN_INCLUDE = { weekendRotas: true, covers: { where: { status: "FILLED" as const } } };

export const toPlan = (r: Loaded): RotaPlan => ({
    startDate: r.startDate.slice(0, 10),
    endDate: r.endDate.slice(0, 10),
    workDays: r.workDays,
    assignments: (r.assignments ?? {}) as Record<string, string | null>,
    weekend: r.weekendRotas.map(w => ({ date: w.date.slice(0, 10), memberId: w.memberId })),
    covers: r.covers.map(c => ({ memberId: c.memberId, coveredById: c.coveredById, startDate: c.startDate, endDate: c.endDate })),
});

/** Published rotas of a team that touch a date range, as plans. */
export async function plansAround(teamId: string, from: string, to: string): Promise<RotaPlan[]> {
    const rows = await prisma.rotaGeneration.findMany({ where: { teamId, status: "PUBLISHED", startDate: { lte: `${to}~` }, endDate: { gte: from } }, include: PLAN_INCLUDE });
    return rows.map(toPlan);
}

/** A team's own limits over the defaults. `block` stops a rota that breaks them from being published. */
export type TeamLimits = Limits & { weekStart: number; block: boolean };
export async function limitsOf(team: { limits: unknown }): Promise<TeamLimits> {
    const own = (team.limits ?? {}) as Partial<TeamLimits>;
    return { ...LIMITS, block: false, ...own, weekStart: (await orgRegion()).weekStart };
}
export const zoneOf = async (team: { timezone: string | null }) => team.timezone ?? (await orgRegion()).timezone;

export type GuardNote = { memberId: string; memberName: string; code: string; text: string };

/** Rest and hours problems for everyone on a rota, including the hand-over from the one before it. */
export async function guardNotes(teamId: string, plan: RotaPlan, members: Pick<MemberSnapshot, "id" | "name">[], shifts: ShiftTimes[]): Promise<GuardNote[]> {
    const limits = await limitsOf(await prisma.team.findUniqueOrThrow({ where: { id: teamId }, select: { limits: true } }));
    const before = await plansAround(teamId, addDay(plan.startDate, -7), addDay(plan.startDate, -1));
    const rotas = [plan, ...before.filter(p => p.startDate < plan.startDate)];
    const byId = new Map(shifts.map(s => [s.id, s]));
    const days = daysBetween(addDay(plan.startDate, -7), plan.endDate);
    return members.flatMap(m =>
        checkPlan(days, planFor(m.id, rotas, byId), limits)
            .filter(f => f.day >= plan.startDate)
            .map(f => ({ memberId: m.id, memberName: m.name, code: f.code, text: describeFinding(f) })));
}
