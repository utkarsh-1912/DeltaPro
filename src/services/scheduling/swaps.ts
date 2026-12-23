import { SwapStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit, notify } from "@/lib/activity";
import { HttpError, type SessionUser } from "@/lib/api";
import { canManageTeam, myMemberIds, visibleTeamIds } from "./access";
import { applySwap, type MemberSnapshot } from "./rotas";

const OPEN: SwapStatus[] = [SwapStatus.PENDING_PEER, SwapStatus.PENDING_MANAGER];

/**
 * Swap requests, the way Deputy and When I Work do it: the requester picks a colleague,
 * the colleague accepts, then the team's manager approves and the swap is applied.
 */
export async function listSwapRequests(actor: SessionUser, teamId?: string) {
    const ids = await visibleTeamIds(actor);
    const mine = await myMemberIds(actor);
    if (teamId && ids && !ids.includes(teamId)) return [];
    const rows = await prisma.shiftSwapRequest.findMany({
        where: { generation: { teamId: teamId ? teamId : ids ? { in: ids } : undefined } },
        include: { generation: { select: { id: true, teamId: true, startDate: true, endDate: true, teamMembersAtGeneration: true, team: { select: { name: true, pmId: true } } } } },
        orderBy: { createdAt: "desc" },
        take: 100,
    });
    const out = [];
    for (const r of rows) {
        const manage = await canManageTeam(actor, r.generation.teamId);
        const involved = mine.includes(r.requesterMemberId) || mine.includes(r.targetMemberId);
        if (!manage && !involved) continue;
        const roster = (r.generation.teamMembersAtGeneration as MemberSnapshot[] | null) ?? [];
        const name = (id: string) => roster.find(m => m.id === id)?.name ?? "Someone";
        out.push({
            id: r.id,
            kind: r.kind,
            status: r.status,
            reason: r.reason,
            decisionNote: r.decisionNote,
            createdAt: r.createdAt,
            decidedAt: r.decidedAt,
            rota: { id: r.generation.id, team: r.generation.team.name, startDate: r.generation.startDate.slice(0, 10), endDate: r.generation.endDate.slice(0, 10) },
            requester: { memberId: r.requesterMemberId, name: name(r.requesterMemberId) },
            target: { memberId: r.targetMemberId, name: name(r.targetMemberId) },
            can: {
                accept: r.status === SwapStatus.PENDING_PEER && mine.includes(r.targetMemberId),
                approve: r.status === SwapStatus.PENDING_MANAGER && manage,
                cancel: OPEN.includes(r.status) && mine.includes(r.requesterMemberId),
            },
        });
    }
    return out;
}

export async function requestSwap(actor: SessionUser, input: { generationId: string; kind: "SHIFT" | "WEEKEND"; targetMemberId: string; reason?: string | null }) {
    const rota = await prisma.rotaGeneration.findUnique({ where: { id: input.generationId }, include: { team: true } });
    if (!rota || rota.status !== "PUBLISHED") throw new HttpError(404, "Rota not found.");
    const roster = (rota.teamMembersAtGeneration as MemberSnapshot[] | null) ?? [];
    const mine = await myMemberIds(actor);
    const me = roster.find(m => mine.includes(m.id));
    if (!me) throw new HttpError(403, "You are not on this rota.");
    const target = roster.find(m => m.id === input.targetMemberId);
    if (!target || target.id === me.id) throw new HttpError(400, "Pick a colleague on the same rota.");
    if (await prisma.shiftSwapRequest.count({ where: { generationId: rota.id, kind: input.kind, status: { in: OPEN }, requesterMemberId: me.id, targetMemberId: target.id } })) {
        throw new HttpError(409, "You already have an open request with this person.");
    }
    const req = await prisma.shiftSwapRequest.create({
        data: { generationId: rota.id, kind: input.kind, requesterMemberId: me.id, targetMemberId: target.id, reason: input.reason || null, requestedById: actor.id },
    });
    await notify(prisma, target.userId, "Swap request", `${me.name} asked to swap ${input.kind === "SHIFT" ? "shifts" : "weekend cover"} with you for ${rota.startDate.slice(0, 10)}.`, "task");
    return req;
}

export type SwapAction = "accept" | "decline" | "approve" | "reject" | "cancel";

export async function actOnSwap(actor: SessionUser, id: string, action: SwapAction, note?: string | null) {
    const req = await prisma.shiftSwapRequest.findUnique({ where: { id }, include: { generation: { include: { team: true } } } });
    if (!req) throw new HttpError(404, "Swap request not found.");
    const mine = await myMemberIds(actor);
    const roster = (req.generation.teamMembersAtGeneration as MemberSnapshot[] | null) ?? [];
    const userOf = (memberId: string) => roster.find(m => m.id === memberId)?.userId ?? null;
    const done = (status: SwapStatus) =>
        prisma.shiftSwapRequest.update({ where: { id }, data: { status, decidedById: actor.id, decidedAt: new Date(), decisionNote: note || null } });

    switch (action) {
        case "accept":
        case "decline": {
            if (req.status !== SwapStatus.PENDING_PEER || !mine.includes(req.targetMemberId)) throw new HttpError(403, "Only the colleague asked can answer this.");
            if (action === "decline") {
                await done(SwapStatus.DECLINED);
                await notify(prisma, userOf(req.requesterMemberId), "Swap declined", "Your colleague declined the swap.", "alert");
                break;
            }
            await prisma.shiftSwapRequest.update({ where: { id }, data: { status: SwapStatus.PENDING_MANAGER } });
            await notify(prisma, req.generation.team.pmId, "Swap needs approval", `A swap on ${req.generation.team.name} is waiting for you.`, "task");
            break;
        }
        case "approve":
        case "reject": {
            if (req.status !== SwapStatus.PENDING_MANAGER) throw new HttpError(409, "This request is not waiting for a manager.");
            if (!(await canManageTeam(actor, req.generation.teamId))) throw new HttpError(403, "Only the team's manager can decide this.");
            // Claim the request first: a second click finds it already decided. If the swap fails, the claim rolls back.
            await prisma.$transaction(async tx => {
                const { count } = await tx.shiftSwapRequest.updateMany({
                    where: { id, status: SwapStatus.PENDING_MANAGER },
                    data: { status: action === "approve" ? SwapStatus.APPROVED : SwapStatus.REJECTED, decidedById: actor.id, decidedAt: new Date(), decisionNote: note || null },
                });
                if (count === 0) throw new HttpError(409, "Someone already decided this request.");
                if (action === "approve") {
                    await applySwap(tx, actor, req.generationId, { kind: req.kind, memberId1: req.requesterMemberId, memberId2: req.targetMemberId, requestId: id });
                }
            });
            for (const m of [req.requesterMemberId, req.targetMemberId]) {
                await notify(prisma, userOf(m), `Swap ${action === "approve" ? "approved" : "rejected"}`, `The ${req.kind === "SHIFT" ? "shift" : "weekend"} swap was ${action === "approve" ? "approved and applied" : "rejected"}.`, action === "approve" ? "success" : "alert");
            }
            break;
        }
        case "cancel": {
            if (!OPEN.includes(req.status) || !mine.includes(req.requesterMemberId)) throw new HttpError(403, "Only the person who asked can cancel an open request.");
            await done(SwapStatus.CANCELLED);
            break;
        }
    }
    await audit(prisma, actor.id, `swap.${action}`, "ShiftSwapRequest", id);
    return prisma.shiftSwapRequest.findUnique({ where: { id } });
}
