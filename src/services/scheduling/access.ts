import { prisma } from "@/lib/prisma";
import { HttpError, isPeopleAdmin, type SessionUser } from "@/lib/api";
import { Role } from "@prisma/client";

/**
 * Who sees and manages which team:
 *  - ADMIN and HR: every team, can manage all.
 *  - PM: manages the teams they lead; sees those plus teams they are a member of.
 *  - Everyone else: sees the teams they are a member of, read-only.
 */
export async function visibleTeamIds(actor: SessionUser): Promise<string[] | null> {
    if (isPeopleAdmin(actor)) return null;
    const [led, memberOf] = await Promise.all([
        actor.role === Role.PM ? prisma.team.findMany({ where: { pmId: actor.id }, select: { id: true } }) : Promise.resolve([]),
        prisma.teamMember.findMany({ where: { userId: actor.id, teamId: { not: null } }, select: { teamId: true } }),
    ]);
    return [...new Set([...led.map(t => t.id), ...memberOf.map(m => m.teamId!)])];
}

export async function canManageTeam(actor: SessionUser, teamId: string): Promise<boolean> {
    if (isPeopleAdmin(actor)) return true;
    if (actor.role !== Role.PM) return false;
    const team = await prisma.team.findUnique({ where: { id: teamId }, select: { pmId: true } });
    return team?.pmId === actor.id;
}

export async function assertManage(actor: SessionUser, teamId: string | null | undefined) {
    if (!teamId) {
        if (isPeopleAdmin(actor)) return;
        throw new HttpError(403, "Only HR or an admin can manage people outside a team.");
    }
    const team = await prisma.team.findUnique({ where: { id: teamId }, select: { id: true } });
    if (!team) throw new HttpError(404, "Team not found.");
    if (!(await canManageTeam(actor, teamId))) throw new HttpError(403, "You can only manage teams you lead.");
}

export async function assertView(actor: SessionUser, teamId: string) {
    const ids = await visibleTeamIds(actor);
    if (ids && !ids.includes(teamId)) throw new HttpError(403, "You are not on this team.");
}

/** The rota member records that belong to the signed-in person. */
export const myMemberIds = async (actor: SessionUser) =>
    (await prisma.teamMember.findMany({ where: { userId: actor.id }, select: { id: true } })).map(m => m.id);
