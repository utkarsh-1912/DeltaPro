import test from "node:test";
import assert from "node:assert/strict";
import { dbTest, makeOrg, status } from "./helpers";

test("cover and the assistant", dbTest, async t => {
    delete process.env.GEMINI_API_KEY; delete process.env.GOOGLE_API_KEY; delete process.env.GOOGLE_GENAI_API_KEY;
    const { prisma, rootPrisma: root } = await import("@/lib/prisma");
    const C = await import("@/services/scheduling/cover");
    const R = await import("@/services/scheduling/rotas");
    const { liveFloor } = await import("@/services/scheduling/live");
    const { addDay, dayString, weekday } = await import("@/services/scheduling/guard");
    const A = await import("@/services/assistant");
    const { signToken } = await import("@/integrations/crypto");
    const { org, users, inOrg } = await makeOrg("cover", { lead: { role: "PM" }, ann: { manager: "lead" }, bob: {}, cat: {}, dan: {}, out: {} });
    const { admin, lead, ann, bob, cat, dan, out } = users;
    const today = dayString(Math.floor(Date.now() / 86400000));
    const monday = addDay(today, -((weekday(today) + 6) % 7));
    const day = addDay(monday, 7); // next Monday
    const member: Record<string, string> = {};
    let rotaId = "";

    await t.test("set up a published rota", () => inOrg(async () => {
        const team = await prisma.team.create({ data: { name: "Ops", pmId: lead.id } });
        const s = async (name: string, a: string, b: string, sequence: number) => (await prisma.shift.create({ data: { name, startTime: a, endTime: b, sequence, color: "#888", isExtreme: false, minTeam: 1, maxTeam: 9, teamId: team.id } })).id;
        const [am, night] = [await s("Day", "09:00", "17:00", 1), await s("Night", "22:00", "06:00", 2)];
        for (const [n, u] of Object.entries({ ann, bob, cat, dan })) member[n] = (await prisma.teamMember.create({ data: { name: n, email: u.email, userId: u.id, teamId: team.id } })).id;
        const roster = Object.entries(member).map(([name, id]) => ({ id, name, email: users[name].email, userId: users[name].id, fixedShiftId: null }));
        rotaId = (await prisma.rotaGeneration.create({ data: { teamId: team.id, startDate: monday, endDate: addDay(monday, 13), status: "PUBLISHED", teamMembersAtGeneration: roster, assignments: { [member.ann]: am, [member.bob]: null, [member.cat]: null, [member.dan]: night } } })).id;
    }));

    let id = "";
    await t.test("people report for themselves, leads for their team, nobody else", () => inOrg(async () => {
        await assert.rejects(C.reportAbsence(bob, { memberId: member.ann, startDate: day, endDate: day }), status(403));
        await assert.rejects(C.reportAbsence(out, { startDate: day, endDate: day }), status(400));
        await assert.rejects(C.reportAbsence(bob, { startDate: day, endDate: day }), status(400), "no shift that day");
        id = (await C.reportAbsence(ann, { startDate: day, endDate: day, reason: "Hospital" })).id;
        await assert.rejects(C.reportAbsence(lead, { memberId: member.ann, startDate: day, endDate: day }), status(409));
    }));

    await t.test("only the lead sees the ranking, and unsafe people can't be asked", () => inOrg(async () => {
        await assert.rejects(C.coverCandidates(ann, id), status(403));
        const r = await C.coverCandidates(lead, id);
        assert.deepEqual(r.candidates.map(c => c.memberId).sort(), [member.bob, member.cat].sort());
        assert.ok(r.ruledOut.some(x => x.memberId === member.dan));
        await assert.rejects(C.offerCover(lead, id, [member.dan]), status(400));
        await C.offerCover(lead, id, [member.bob, member.cat]);
        const seen = (await C.listCovers(bob)).find(x => x.id === id)!;
        assert.equal(seen.reason, null, "a health reason stays with the lead");
        assert.equal((await C.listCovers(lead)).find(x => x.id === id)!.reason, "Hospital");
        assert.equal((await C.listCovers(out)).length, 0);
    }));

    await t.test("two people accepting at once: one gets it", () => inOrg(async () => {
        await assert.rejects(C.respondToOffer(dan, id, true), status(403));
        const r = await Promise.allSettled([C.respondToOffer(bob, id, true), C.respondToOffer(cat, id, true)]);
        assert.equal(r.filter(x => x.status === "fulfilled").length, 1);
        assert.equal((r.find(x => x.status === "rejected") as any).reason.status, 409);
        const c = await prisma.shiftCover.findUniqueOrThrow({ where: { id }, include: { offers: true } });
        assert.equal(c.status, "FILLED");
        assert.deepEqual(c.offers.map(o => o.status).sort(), ["ACCEPTED", "CLOSED"]);
        assert.equal(c.offers.find(o => o.status === "ACCEPTED")!.memberId, c.coveredById);
        await assert.rejects(C.cancelCover(ann, id), status(409));
    }));

    await t.test("rest notes and lateness are for managers", () => inOrg(async () => {
        const asLead = await R.getRota(lead, rotaId), asBob = await R.getRota(bob, rotaId);
        assert.ok(asLead.guard.some(g => g.memberId === member.dan && g.code === "NIGHTS"));
        assert.equal(asBob.guard.length, 0);
        const floor = await liveFloor(bob, org);
        assert.equal(floor.teams.length, 1);
        assert.ok(!floor.teams[0].people.some(p => p.state === "LATE"));
        assert.equal((await liveFloor(out, org)).teams.length, 0);
    }));

    await t.test("the assistant proposes, and only a yes from the same person acts", () => inOrg(async () => {
        const count = () => prisma.leaveRequest.count();
        const friday = addDay(monday, 11);
        const reply = await A.ask(bob, org, `take ${friday} off`);
        assert.equal(reply.confirm!.title, "Request leave");
        assert.equal(await count(), 0, "asking changes nothing");
        await assert.rejects(A.confirmAction(cat, reply.confirm!.token), status(403));
        await assert.rejects(A.confirmAction(bob, reply.confirm!.token.replace(/^./, "x")), status(400));
        await assert.rejects(A.confirmAction(bob, signToken({ purpose: "signup", email: "x" }, 60)), status(400));
        assert.equal(await count(), 0);
        await A.confirmAction(bob, reply.confirm!.token);
        assert.equal(await count(), 1);
        await assert.rejects(A.confirmAction(bob, reply.confirm!.token), status(409), "a second yes doesn't book twice");
        assert.equal(await count(), 1);
        const r = await prisma.leaveRequest.findFirstOrThrow();
        assert.equal(r.userId, bob.id);
        assert.equal(r.startDate.toISOString().slice(0, 10), friday);
    }));

    await t.test("the assistant shows only what the person may see", () => inOrg(async () => {
        await prisma.leaveRequest.updateMany({ data: { status: "APPROVED", type: "SICK", reason: "Private" } });
        const away = await A.ask(cat, org, "who is away next week?");
        assert.ok(away.rows!.some(r => r.label === "bob"));
        assert.ok(!/sick|private/i.test(JSON.stringify(away)));
        assert.equal((await A.ask(out, org, "who's on shift?")).rows, undefined);
        for (const q of ["How much leave do I have?", "when am I working?", "what's waiting for me to approve?", "delete everyone", "open payroll"]) assert.ok((await A.ask(ann, org, q)).text, q);
        assert.equal(await prisma.user.count(), 7);
        void admin;
    }));
    await root.$disconnect();
});
