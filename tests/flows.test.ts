import test from "node:test";
import assert from "node:assert/strict";
import { dbTest, makeOrg, status } from "./helpers";

test("leave, rotas, plans and jobs", dbTest, async t => {
    const { prisma, rootPrisma: root } = await import("@/lib/prisma");
    const L = await import("@/services/leave");
    const R = await import("@/services/scheduling/rotas");
    const S = await import("@/services/scheduling/setup");
    const { updateOrganization } = await import("@/services/organizations");
    const J = await import("@/services/jobs");
    const { org, users, inOrg } = await makeOrg("flows", { hr: { role: "HR" }, lead: { role: "PM" }, emp: { manager: "lead" }, other: {} });
    const { admin, lead, emp, other } = users;

    await t.test("leave reserves the balance and only a manager decides", () => inOrg(async () => {
        const year = new Date().getUTCFullYear() + 1;
        await L.ensureBalances(emp.id, year);
        const r: any = await L.createLeaveRequest(emp, { type: "VACATION", startDate: `${year}-03-01`, endDate: `${year}-03-05` } as any);
        await assert.rejects(L.createLeaveRequest(emp, { type: "VACATION", startDate: `${year}-03-04`, endDate: `${year}-03-06` } as any), "overlap");
        await assert.rejects(L.decideLeave(other, r.id, "APPROVED"), status(403));
        const two = await Promise.allSettled([L.decideLeave(lead, r.id, "APPROVED"), L.decideLeave(lead, r.id, "APPROVED")]);
        assert.ok(two.some(x => x.status === "fulfilled"));
        const b = await prisma.leaveBalance.findFirstOrThrow({ where: { userId: emp.id, year, type: "VACATION" } });
        assert.equal(b.used, r.duration, "deducted once");
        assert.equal(b.available, b.total - b.used);
    }));

    await t.test("a rota edit on a stale version is refused, not merged over", () => inOrg(async () => {
        const team = await S.createTeam(admin, { name: "Ops", pmId: lead.id });
        await S.createShift(lead, team.id, { name: "Day", startTime: "09:00", endTime: "17:00", isExtreme: false, minTeam: 1, maxTeam: 5 });
        const night = await S.createShift(lead, team.id, { name: "Night", startTime: "22:00", endTime: "06:00", isExtreme: true, minTeam: 1, maxTeam: 5 });
        const empMember = (await S.createMember(lead, { name: "emp", email: emp.email, teamId: team.id })).id;
        const m2 = await S.createMember(lead, { name: "other", email: other.email, teamId: team.id });
        const rota: any = await R.generateRota(lead, { teamId: team.id, startDate: "2027-01-04", weeks: 2, mode: "draft" });
        await assert.rejects(inOrg(() => R.getRota(emp, rota.id)), status(404)); // drafts are private
        await R.publishRota(lead, rota.id);
        const v = (await R.getRota(lead, rota.id)).version;
        const edits = await Promise.allSettled([
            R.updateRota(lead, rota.id, { version: v, comments: { [empMember]: "first" } }),
            R.updateRota(lead, rota.id, { version: v, assignments: { [m2.id]: night.id }, comments: { [m2.id]: "second" } }),
        ]);
        assert.equal(edits.filter(x => x.status === "fulfilled").length, 1);
        assert.equal((edits.find(x => x.status === "rejected") as any).reason.status, 409);
        await assert.rejects(R.updateRota(emp, rota.id, { comments: {} }), status(403));
    }));

    await t.test("only the platform operator can move a plan up", async () => {
        await inOrg(() => updateOrganization(admin, org.id, { plan: "GROWTH" }));
        await assert.rejects(inOrg(() => updateOrganization(admin, org.id, { plan: "ENTERPRISE" })), status(402));
        process.env.PLATFORM_ADMIN_EMAILS = admin.email;
        await inOrg(() => updateOrganization(admin, org.id, { plan: "ENTERPRISE" }));
        delete process.env.PLATFORM_ADMIN_EMAILS;
    });

    await t.test("job runs are recorded and health reports a stopped or failing job", async () => {
        await root.jobRun.deleteMany();
        assert.equal((await J.health()).ok, false);
        for (const j of ["all", "cleanup"]) await J.runJob(j);
        assert.deepEqual((await J.health()).jobs, { "auto-logout": "ok", dispatch: "ok", sync: "ok", leave: "ok", billing: "ok", cleanup: "ok" });
        await root.jobRun.update({ where: { name: "sync" }, data: { lastOkAt: new Date(Date.now() - 30 * 3600000) } });
        assert.equal((await J.health()).jobs.sync, "overdue");
        const original = J.JOBS.sync;
        J.JOBS.sync = async () => { throw new Error("vendor down"); };
        await J.runJob("sync");
        J.JOBS.sync = original;
        assert.equal((await J.health()).jobs.sync, "failing");
    });
    await root.$disconnect();
});
