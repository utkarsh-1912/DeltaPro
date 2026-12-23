import type { Organization } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/api";
import { localNow } from "@/lib/region";
import { canManageTeam, visibleTeamIds } from "./access";
import { isUnavailableOn, unavailabilityFor } from "./setup";
import { addDay, planFor, shiftMinutes, startMinute } from "./guard";
import { PLAN_INCLUDE, toPlan } from "./plans";
import type { MemberSnapshot } from "./rotas";

export type LiveState = "ON" | "LATE" | "DUE" | "DONE" | "AWAY" | "OFF";
const LATE_AFTER = 15;

/** Where someone stands right now. A shift from yesterday counts while it runs past midnight. */
export function stateNow(input: { minute: number; today: { start: number; length: number } | null; yesterday: { start: number; length: number } | null; clockedIn: boolean; loggedToday: boolean; away: boolean }): LiveState {
    if (input.clockedIn) return "ON";
    if (input.away) return "AWAY";
    const overnight = input.yesterday && input.minute < input.yesterday.start + input.yesterday.length - 1440;
    if (overnight) return input.loggedToday ? "DONE" : "LATE";
    if (!input.today) return "OFF";
    if (input.minute >= input.today.start + input.today.length) return "DONE";
    if (input.loggedToday) return "DONE";
    return input.minute > input.today.start + LATE_AFTER ? "LATE" : "DUE";
}

/** Everyone on a published rota today, for the teams the person may see. */
export async function liveFloor(actor: SessionUser, org: Organization) {
    const here = localNow(org.timezone);
    // Teams can be a day ahead or behind, so load a day either side and let each team decide.
    const first = addDay(here.day, -2), last = addDay(here.day, 1);
    const ids = await visibleTeamIds(actor);
    const rotas = await prisma.rotaGeneration.findMany({
        where: { status: "PUBLISHED", startDate: { lte: `${last}~` }, endDate: { gte: first }, ...(ids ? { teamId: { in: ids } } : {}) },
        include: { ...PLAN_INCLUDE, team: { select: { id: true, name: true, timezone: true } } },
    });
    const teamIds = [...new Set(rotas.map(r => r.teamId))];
    const [shifts, open] = await Promise.all([
        prisma.shift.findMany({ where: { teamId: { in: teamIds } }, orderBy: { sequence: "asc" } }),
        prisma.shiftCover.findMany({ where: { status: "OPEN", startDate: { lte: last }, endDate: { gte: first }, generation: { teamId: { in: teamIds } } }, select: { memberId: true, startDate: true, endDate: true } }),
    ]);
    const byId = new Map(shifts.map(s => [s.id, s]));
    const rosters = new Map(teamIds.map(t => [t, new Map(rotas.filter(r => r.teamId === t).flatMap(r => (r.teamMembersAtGeneration as MemberSnapshot[] | null) ?? []).map(m => [m.id, m]))]));
    const everyone = [...rosters.values()].flatMap(r => [...r.values()]);
    const users = everyone.map(m => m.userId).filter((x): x is string => !!x);
    const [away, logs] = await Promise.all([
        unavailabilityFor(everyone.map(m => m.id)),
        prisma.attendanceLog.findMany({ where: { userId: { in: users }, loginTime: { gte: new Date(Date.now() - 24 * 3600000) } }, select: { userId: true, loginTime: true, logoutTime: true, isWfh: true } }),
    ]);

    const teams = await Promise.all(teamIds.map(async teamId => {
        const manage = await canManageTeam(actor, teamId);
        const timezone = rotas.find(r => r.teamId === teamId)!.team.timezone ?? org.timezone;
        const { day, minute } = localNow(timezone);
        // The dial shows one clock, so each team's shifts are placed where they fall on the viewer's organization clock.
        const ahead = minute - here.minute;
        const yesterday = addDay(day, -1);
        const missing = new Set(open.filter(o => o.startDate <= day && day <= o.endDate).map(o => o.memberId));
        const plans = rotas.filter(r => r.teamId === teamId).map(toPlan);
        const people = [...rosters.get(teamId)!.values()].map(m => {
            const plan = planFor(m.id, plans, byId);
            const span = (d: string) => { const s = plan(d); return s ? { start: startMinute(s), dialStart: (((startMinute(s) - ahead) % 1440) + 1440) % 1440, length: shiftMinutes(s) } : null; };
            const mine = logs.filter(l => l.userId === m.userId);
            const session = mine.find(l => !l.logoutTime);
            const running = span(yesterday);
            const now = running && minute < running.start + running.length - 1440 ? plan(yesterday) : plan(day);
            const s = now ? byId.get(now.id)! : null;
            let state = stateNow({ minute, today: span(day), yesterday: running, clockedIn: !!session, loggedToday: mine.some(l => localNow(timezone, l.loginTime).day === day), away: missing.has(m.id) || isUnavailableOn(away, m.id, day) });
            // Someone without a login can't clock in, so "late" would always be wrong. And it is their manager's business only.
            if (state === "LATE" && (!m.userId || !manage)) state = "DUE";
            return { memberId: m.id, name: m.name, state, remote: !!session?.isWfh, linked: !!m.userId, shift: s && { id: s.id, name: s.name, color: s.color, startTime: s.startTime, endTime: s.endTime } };
        });
        return { id: teamId, name: rotas.find(r => r.teamId === teamId)!.team.name, manage, day, minute, timezone, shifts: shifts.filter(s => s.teamId === teamId).map(s => ({ id: s.id, name: s.name, color: s.color, startTime: s.startTime, endTime: s.endTime, start: startMinute(s), dialStart: (((startMinute(s) - ahead) % 1440) + 1440) % 1440, length: shiftMinutes(s), minTeam: s.minTeam })), people };
    }));
    return { day: here.day, minute: here.minute, timezone: org.timezone, teams: teams.filter(t => t.people.length) };
}
