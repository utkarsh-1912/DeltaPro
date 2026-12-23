import { CoverStatus, OfferStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit, notify } from "@/lib/activity";
import { HttpError, type SessionUser } from "@/lib/api";
import { localNow } from "@/lib/region";
import { assertManage, canManageTeam, myMemberIds, visibleTeamIds } from "./access";
import { isUnavailableOn, unavailabilityFor } from "./setup";
import { addDay, dayString, daysBetween, planFor, rankCover } from "./guard";
import { limitsOf, plansAround, zoneOf } from "./plans";
import type { MemberSnapshot } from "./rotas";

const rosterOf = (v: unknown) => (Array.isArray(v) ? (v as MemberSnapshot[]) : []);
const today = () => dayString(Math.floor(Date.now() / 86400000));

async function load(id: string) {
    const cover = await prisma.shiftCover.findUnique({ where: { id }, include: { generation: { include: { team: true } }, offers: true } });
    if (!cover) throw new HttpError(404, "Cover request not found.");
    return cover;
}

/** Days in the range on which this person is due to work. */
async function dueDays(teamId: string, memberId: string, from: string, to: string) {
    const [plans, shifts] = await Promise.all([plansAround(teamId, from, to), prisma.shift.findMany({ where: { teamId } })]);
    const plan = planFor(memberId, plans, new Map(shifts.map(s => [s.id, s])));
    return daysBetween(from, to).filter(d => plan(d));
}

/** Someone can't work. They can say so themselves, or a manager can record it. */
export async function reportAbsence(actor: SessionUser, input: { memberId?: string; startDate: string; endDate: string; reason?: string | null }) {
    if (input.endDate < input.startDate) throw new HttpError(400, "The end date is before the start date.");
    if (daysBetween(input.startDate, input.endDate).length > 14) throw new HttpError(400, "Ask for cover up to 14 days at a time.");
    const mine = await myMemberIds(actor);
    const ids = input.memberId ? [input.memberId] : mine;
    const rotas = await prisma.rotaGeneration.findMany({ where: { status: "PUBLISHED", startDate: { lte: `${input.startDate}~` }, endDate: { gte: input.startDate } }, include: { team: true } });
    const rota = rotas.find(r => rosterOf(r.teamMembersAtGeneration).some(m => ids.includes(m.id)));
    if (!rota) throw new HttpError(400, input.memberId ? "That person isn't on a published rota then." : "You aren't on a published rota then.");
    const member = rosterOf(rota.teamMembersAtGeneration).find(m => ids.includes(m.id))!;
    if (!mine.includes(member.id)) await assertManage(actor, rota.teamId);
    // A night shift that began yesterday can still need someone.
    if (input.startDate < addDay(localNow(await zoneOf(rota.team)).day, -1)) throw new HttpError(400, "Cover is for today or later.");
    if (input.endDate > rota.endDate.slice(0, 10)) throw new HttpError(400, `This rota ends on ${rota.endDate.slice(0, 10)}. Ask for the days after that separately.`);
    if ((await dueDays(rota.teamId, member.id, input.startDate, input.endDate)).length === 0) throw new HttpError(400, `${member.name} has no shifts on those days.`);
    if (await prisma.shiftCover.count({ where: { memberId: member.id, status: { not: CoverStatus.CANCELLED }, startDate: { lte: input.endDate }, endDate: { gte: input.startDate } } })) {
        throw new HttpError(409, "There is already a cover request for those days.");
    }
    const cover = await prisma.shiftCover.create({ data: { generationId: rota.id, memberId: member.id, startDate: input.startDate, endDate: input.endDate, reason: input.reason || null, createdById: actor.id } });
    if (rota.team.pmId !== actor.id) await notify(prisma, rota.team.pmId, "Cover needed", `${member.name} can't work ${input.startDate === input.endDate ? input.startDate : `${input.startDate} to ${input.endDate}`} on ${rota.team.name}.`, "alert");
    await audit(prisma, actor.id, "cover.requested", "ShiftCover", cover.id, { memberId: member.id });
    return cover;
}

/** Open and recent requests the person may see: their team's if they manage it, else their own and offers to them. */
export async function listCovers(actor: SessionUser) {
    const [teams, mine] = await Promise.all([visibleTeamIds(actor), myMemberIds(actor)]);
    const rows = await prisma.shiftCover.findMany({
        where: { endDate: { gte: addDay(today(), -14) }, generation: teams ? { teamId: { in: teams } } : {} },
        include: { offers: true, generation: { select: { teamId: true, teamMembersAtGeneration: true, assignments: true, team: { select: { name: true } } } } },
        orderBy: [{ status: "asc" }, { startDate: "asc" }],
        take: 100,
    });
    const shifts = new Map((await prisma.shift.findMany({ where: { teamId: { in: [...new Set(rows.map(r => r.generation.teamId))] } } })).map(s => [s.id, s]));
    const manages = new Map<string, boolean>();
    for (const r of rows) if (!manages.has(r.generation.teamId)) manages.set(r.generation.teamId, await canManageTeam(actor, r.generation.teamId));
    return rows.flatMap(r => {
        const manage = manages.get(r.generation.teamId)!;
        const offer = r.offers.find(o => mine.includes(o.memberId));
        if (!manage && !mine.includes(r.memberId) && !offer) return [];
        const roster = rosterOf(r.generation.teamMembersAtGeneration);
        const name = (id: string | null) => roster.find(m => m.id === id)?.name ?? null;
        const shiftId = (r.generation.assignments as Record<string, string | null>)[r.memberId];
        const s = shiftId ? shifts.get(shiftId) : null;
        return [{
            id: r.id, status: r.status, startDate: r.startDate, endDate: r.endDate, team: r.generation.team.name,
            // A health reason is for the manager and the person, not for everyone asked to help.
            reason: manage || mine.includes(r.memberId) ? r.reason : null,
            member: name(r.memberId), coveredBy: name(r.coveredById),
            shift: s ? { name: s.name, startTime: s.startTime, endTime: s.endTime, color: s.color, isExtreme: s.isExtreme } : null,
            offers: manage ? r.offers.map(o => ({ memberId: o.memberId, name: name(o.memberId), status: o.status })) : [],
            can: { manage: manage && r.status === "OPEN", respond: r.status === "OPEN" && offer?.status === "OFFERED", cancel: r.status === "OPEN" && (manage || mine.includes(r.memberId)) },
        }];
    });
}

/** Ranked stand-ins for a request, with who was ruled out and why. */
export async function coverCandidates(actor: SessionUser, id: string) {
    const cover = await load(id);
    const { teamId } = cover.generation;
    await assertManage(actor, teamId);
    const from = addDay(cover.startDate, -7), to = addDay(cover.endDate, 7);
    const roster = rosterOf(cover.generation.teamMembersAtGeneration);
    const [plans, shifts, days, away, recent, current] = await Promise.all([
        plansAround(teamId, from, to),
        prisma.shift.findMany({ where: { teamId } }),
        dueDays(teamId, cover.memberId, cover.startDate, cover.endDate),
        unavailabilityFor(roster.map(m => m.id)),
        prisma.shiftCover.groupBy({ by: ["coveredById"], where: { status: "FILLED", coveredById: { in: roster.map(m => m.id) }, startDate: { gte: addDay(today(), -90) } }, _count: true }),
        prisma.teamMember.findMany({ where: { teamId }, select: { id: true } }),
    ]);
    if (!days.length) return { candidates: [], ruledOut: [], asked: [] };
    const still = new Set(current.map(m => m.id));
    const result = rankCover({
        absentId: cover.memberId, days, rotas: plans, shifts,
        members: roster.filter(m => still.has(m.id) || m.id === cover.memberId).map(m => ({ id: m.id, name: m.name })),
        onLeave: (m, d) => isUnavailableOn(away, m, d),
        limits: await limitsOf(cover.generation.team),
        recentCovers: Object.fromEntries(recent.map(r => [r.coveredById, r._count])),
    });
    return { ...result, asked: cover.offers.map(o => o.memberId) };
}

/** Ask people to cover. Only those the ranking allows, checked again now. */
export async function offerCover(actor: SessionUser, id: string, memberIds: string[]) {
    const cover = await load(id);
    if (cover.status !== CoverStatus.OPEN) throw new HttpError(409, "This request is no longer open.");
    const { candidates } = await coverCandidates(actor, id);
    const allowed = new Set(candidates.map(c => c.memberId));
    if (!memberIds.length || memberIds.some(m => !allowed.has(m))) throw new HttpError(400, "Someone you picked can no longer cover. Refresh the list.");
    const { count } = await prisma.coverOffer.createMany({ data: memberIds.map(memberId => ({ coverId: id, memberId })), skipDuplicates: true });
    const roster = rosterOf(cover.generation.teamMembersAtGeneration);
    const already = new Set(cover.offers.map(o => o.memberId));
    for (const m of memberIds) if (!already.has(m)) await notify(prisma, roster.find(r => r.id === m)?.userId, "Can you cover a shift?", `${cover.generation.team.name}, ${cover.startDate === cover.endDate ? cover.startDate : `${cover.startDate} to ${cover.endDate}`}. The first to accept gets it.`, "task");
    await audit(prisma, actor.id, "cover.offered", "ShiftCover", id, { people: count });
    return { asked: count };
}

/** Accept or decline. The first acceptance fills the request; anyone later is told it's gone. */
export async function respondToOffer(actor: SessionUser, id: string, accept: boolean) {
    const cover = await load(id);
    const mine = await myMemberIds(actor);
    const offer = cover.offers.find(o => mine.includes(o.memberId));
    if (!offer) throw new HttpError(403, "You weren't asked to cover this.");
    if (!accept) {
        await prisma.coverOffer.updateMany({ where: { id: offer.id, status: OfferStatus.OFFERED }, data: { status: OfferStatus.DECLINED, respondedAt: new Date() } });
        return { filled: false };
    }
    await prisma.$transaction(async tx => {
        const { count } = await tx.shiftCover.updateMany({ where: { id, status: CoverStatus.OPEN }, data: { status: CoverStatus.FILLED, coveredById: offer.memberId, filledAt: new Date() } });
        if (count === 0) throw new HttpError(409, "Someone else already took this. Thanks for offering.");
        const mineNow = await tx.coverOffer.updateMany({ where: { id: offer.id, status: OfferStatus.OFFERED }, data: { status: OfferStatus.ACCEPTED, respondedAt: new Date() } });
        if (mineNow.count === 0) throw new HttpError(409, "You already answered this.");
        await tx.coverOffer.updateMany({ where: { coverId: id, status: OfferStatus.OFFERED }, data: { status: OfferStatus.CLOSED } });
        const roster = rosterOf(cover.generation.teamMembersAtGeneration);
        const who = roster.find(m => m.id === offer.memberId)?.name ?? "A colleague";
        const absent = roster.find(m => m.id === cover.memberId);
        await notify(tx, cover.generation.team.pmId, "Cover found", `${who} is covering ${absent?.name ?? "the shift"} from ${cover.startDate}.`, "success");
        await notify(tx, absent?.userId, "Your shift is covered", `${who} is covering you from ${cover.startDate}.`, "success");
        await audit(tx, actor.id, "cover.filled", "ShiftCover", id, { memberId: offer.memberId });
    });
    return { filled: true };
}

export async function cancelCover(actor: SessionUser, id: string) {
    const cover = await load(id);
    if (!(await myMemberIds(actor)).includes(cover.memberId)) await assertManage(actor, cover.generation.teamId);
    const { count } = await prisma.shiftCover.updateMany({ where: { id, status: CoverStatus.OPEN }, data: { status: CoverStatus.CANCELLED } });
    if (count === 0) throw new HttpError(409, "Only an open request can be cancelled.");
    await prisma.coverOffer.updateMany({ where: { coverId: id, status: OfferStatus.OFFERED }, data: { status: OfferStatus.CLOSED } });
    await audit(prisma, actor.id, "cover.cancelled", "ShiftCover", id);
}
