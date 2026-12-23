import test from "node:test";
import assert from "node:assert/strict";
import { dbTest, makeOrg, status } from "./helpers";

const refused = (results: PromiseSettledResult<unknown>[], code: number) => {
    assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
    for (const r of results) if (r.status === "rejected") assert.equal(r.reason.status, code);
};

test("audit log text", async t => {
    const A = await import("@/services/audit-log");
    const { regionOf } = await import("@/lib/region");
    const region = regionOf({ timezone: "Europe/Berlin", currency: "EUR", locale: "en-GB", country: "DE" } as any);

    await t.test("spreadsheet formulas stay text", () => {
        assert.equal(A.csvCell("=1+1"), `"'=1+1"`);
        assert.equal(A.csvCell("  @SUM(A1)"), `"'  @SUM(A1)"`);
        assert.equal(A.csvCell("-5"), `"'-5"`);
        assert.equal(A.csvCell('say "hi"'), '"say ""hi"""');
        assert.equal(A.csvCell(null), '""');
        assert.equal(A.csvCell("Zoë"), '"Zoë"');
    });

    await t.test("secrets, identifiers and pay are hidden at any depth", () => {
        assert.deepEqual(A.redact({ apiKey: "abc", nested: [{ accessToken: "x", bank_account: "1" }], name: "Ama", annualAmount: 5, passwordChanged: true }), {
            apiKey: "[hidden]", nested: [{ accessToken: "[hidden]", bank_account: "[hidden]" }], name: "Ama", annualAmount: "[pay hidden]", passwordChanged: true,
        });
        assert.equal(A.redact("Bearer abc"), "[hidden]");
        assert.equal((A.redact("x".repeat(400)) as string).length, 301);
    });

    await t.test("a day starts at local midnight, also when the clocks change", () => {
        assert.equal(A.startOfDayIn("2027-01-15", "Asia/Kolkata").toISOString(), "2027-01-14T18:30:00.000Z");
        assert.equal(A.startOfDayIn("2027-03-28", "Europe/Berlin").toISOString(), "2027-03-27T23:00:00.000Z");
        assert.equal(A.startOfDayIn("2027-03-29", "Europe/Berlin").toISOString(), "2027-03-28T22:00:00.000Z");
        assert.throws(() => A.startOfDayIn("29/03/2027", "Europe/Berlin"), status(400));
    });

    await t.test("codes become sentences", () => {
        const names = new Map([["u1", "Kwame Mensah"]]);
        assert.equal(A.describeAudit({ action: "user.role_changed", entityId: "u1", data: { from: "USER", to: "PM" } }, names, region), "changed the role of Kwame Mensah from employee to manager");
        assert.equal(A.describeAudit({ action: "privacy.erased", entityId: "gone", data: null }, names, region), "erased the personal data of someone");
        assert.equal(A.describeAudit({ action: "thing.new_kind", entityId: "x", data: null }, names, region), "made a change (Thing: new kind)");
    });
});

test("tasks, pages, documents, checklists, reviews and the audit log", dbTest, async t => {
    const { prisma, rootPrisma: root } = await import("@/lib/prisma");
    const T = await import("@/services/tasks");
    const W = await import("@/services/workspace");
    const D = await import("@/services/documents");
    const O = await import("@/services/onboarding");
    const P = await import("@/services/performance");
    const A = await import("@/services/audit-log");
    const { regionOf } = await import("@/lib/region");
    const { org, users, inOrg } = await makeOrg("work", { hr: { role: "HR" }, lead: { role: "PM" }, ann: { manager: "lead" }, bo: {} });
    const other = await makeOrg("workother", {});
    const { admin, hr, lead, ann, bo } = users;
    const project = await inOrg(() => W.createProject(lead, { name: "Harbour move", key: "HAR" }));

    await t.test("changes to different task fields are both kept, and stale text is refused", () => inOrg(async () => {
        const task = await T.createTask(ann, { title: "Pack crates", description: "First", projectId: project.id, assigneeId: bo.id });
        await Promise.all([T.updateTask(ann, task.id, { status: "IN_PROGRESS" }), T.updateTask(bo, task.id, { priority: "HIGH" })]);
        await T.updateTask(ann, task.id, { description: "Second" }, { base: { description: "First" } });
        await assert.rejects(T.updateTask(bo, task.id, { description: "Mine" }, { base: { description: "First" } }), status(409));
        const now = await W.getTask(ann, task.id);
        assert.deepEqual([now.status, now.priority, now.description], ["IN_PROGRESS", "HIGH", "Second"]);
        assert.ok(!JSON.stringify([task, now, await W.listTasks({})]).includes("passwordHash"));
    }));

    await t.test("people from another organization can't be assigned", () => inOrg(async () => {
        const outsider = other.users.admin.id;
        await assert.rejects(T.createTask(ann, { title: "No", projectId: project.id, assigneeId: outsider }), status(400));
        await assert.rejects(W.updateProject(lead, project.id, { ownerId: outsider }), status(400));
        await assert.rejects(P.createGoal(hr, { title: "No", ownerId: outsider }), (e: any) => [400, 403].includes(e.status));
    }));

    await t.test("only the owner or a manager edits a project, and progress is rounded down", () => inOrg(async () => {
        await assert.rejects(W.updateProject(bo, project.id, { name: "Mine" }), status(403));
        const small = await W.createProject(lead, { name: "Small", key: "SML" });
        for (const s of ["DONE", "DONE", "TODO"] as const) await T.createTask(lead, { title: s, projectId: small.id, status: s });
        const row = (await W.listProjects(bo)).find(p => p.id === small.id)!;
        assert.deepEqual([row.taskCount, row.progress, row.status, row.canEdit], [3, 66, "IN_PROGRESS", false]);
    }));

    await t.test("a page keeps the newer text and can't be put inside itself", () => inOrg(async () => {
        const space = await W.createWorkspace(ann, { name: "Handbook" });
        const page = await W.createPage(ann, { title: "Start", workspaceId: space.id });
        const child = await W.createPage(ann, { title: "Child", workspaceId: space.id, parentId: page.id });
        const base = page.updatedAt.toISOString();
        await W.updatePage(ann, page.id, { content: "one", baseUpdatedAt: base });
        await assert.rejects(W.updatePage(lead, page.id, { content: "two", baseUpdatedAt: base }), status(409));
        assert.equal((await W.getPage(ann, page.id)).content, "one");
        await assert.rejects(W.updatePage(ann, page.id, { parentId: child.id }), status(400));
        await assert.rejects(W.updatePage(bo, page.id, { content: "no" }), status(403));
        await W.deletePage(ann, page.id);
        assert.equal((await W.getPage(ann, child.id)).parentId, null);
    }));

    await t.test("only HR sees who has read a policy", () => inOrg(async () => {
        const doc = await D.uploadDocument(hr, { file: new File(["Wear boots."], "safety.txt", { type: "text/plain" }), title: "Safety", category: "POLICY", userId: null, requiresAck: true });
        const first = await D.acknowledgeDocument(ann, doc.id);
        assert.deepEqual(await D.acknowledgeDocument(ann, doc.id), first);
        await assert.rejects(D.acknowledgementReport(lead, doc.id), status(403));
        const report = await D.acknowledgementReport(hr, doc.id);
        assert.deepEqual(report.filter(p => p.acknowledgedAt).map(p => p.id), [ann.id]);
        assert.equal(report.length, 5);
        await assert.rejects(D.uploadDocument(bo, { file: new File(["x"], "x.txt", { type: "text/plain" }), category: "POLICY", userId: null }), status(403));
    }));

    await t.test("one open checklist per person, closed once by the last tick", () => inOrg(async () => {
        const template = await O.saveTemplate(hr, { name: "Short", kind: "ONBOARDING", items: [{ title: "Badge", owner: "EMPLOYEE", dueOffsetDays: -1 }, { title: "Tour", owner: "MANAGER", dueOffsetDays: 0 }] });
        const input = { userId: ann.id, kind: "ONBOARDING" as const, templateId: template.id, startDate: "2027-02-01" };
        await assert.rejects(O.startChecklist(lead, input), status(403));
        refused(await Promise.allSettled([O.startChecklist(hr, input), O.startChecklist(admin, input)]), 409);
        const [list] = await O.listChecklists(ann, {});
        const [badge, tour] = list.tasks;
        assert.deepEqual([badge.assigneeId, badge.dueDate?.toISOString().slice(0, 10), tour.assigneeId], [ann.id, "2027-01-31", lead.id]);
        await assert.rejects(O.setTaskDone(ann, tour.id, true), status(403));
        await assert.rejects(O.reassignTask(lead, tour.id, bo.id), status(403));
        await assert.rejects(O.reassignTask(hr, tour.id, other.users.admin.id), status(400));
        await O.reassignTask(hr, tour.id, bo.id);
        await Promise.all([O.setTaskDone(ann, badge.id, true), O.setTaskDone(bo, tour.id, true)]);
        assert.equal((await prisma.checklist.findUniqueOrThrow({ where: { id: list.id } })).status, "DONE");
        await assert.rejects(O.reassignTask(hr, tour.id, ann.id), status(409));
    }));

    await t.test("reviews launch once, submit once and keep peers confidential", () => inOrg(async () => {
        const cycle = await P.createCycle(hr, { name: "First half", startDate: "2027-01-01", endDate: "2027-06-30", includePeer: true });
        await assert.rejects(P.launchCycle(lead, cycle.id), status(403));
        refused(await Promise.allSettled([P.launchCycle(hr, cycle.id), P.launchCycle(admin, cycle.id)]), 409);
        await P.requestPeerReview(ann, cycle.id, ann.id, bo.id);
        await assert.rejects(P.requestPeerReview(ann, cycle.id, ann.id, bo.id), status(409));
        await assert.rejects(P.requestPeerReview(bo, cycle.id, ann.id, lead.id), status(403));

        const peer = (await P.myReviews(bo)).toWrite.find(r => r.kind === "PEER")!;
        const answer = { rating: 4, answers: { q1: "Calm under pressure" } };
        await assert.rejects(P.submitReview(ann, peer.id, answer), status(403));
        await assert.rejects(P.submitReview(bo, peer.id, { ...answer, rating: 6 }), status(400));
        refused(await Promise.allSettled([P.submitReview(bo, peer.id, answer), P.submitReview(bo, peer.id, answer)]), 409);
        assert.ok(!(await P.myReviews(ann)).aboutMe.some(r => r.id === peer.id));
        assert.ok(!(await P.cycleReviews(ann, cycle.id)).some(r => r.id === peer.id));
        assert.ok((await P.cycleReviews(lead, cycle.id)).some(r => r.id === peer.id));

        await P.closeCycle(hr, cycle.id);
        await assert.rejects(P.closeCycle(hr, cycle.id), status(409));
        const own = (await P.myReviews(ann)).toWrite.find(r => r.kind === "SELF")!;
        await assert.rejects(P.submitReview(ann, own.id, answer), status(409));
    }));

    await t.test("suggestions are private whatever was asked for", () => inOrg(async () => {
        const f = await P.giveFeedback(bo, { toId: ann.id, body: "Try shorter handovers", kind: "CONSTRUCTIVE", visibility: "PUBLIC" });
        assert.equal(f.visibility, "PRIVATE");
        const sees = async (who: any) => (await P.listFeedback(who)).items.some(x => x.id === f.id);
        assert.deepEqual([await sees(bo), await sees(ann), await sees(lead), await sees(hr)], [true, true, true, true]);
        const toBo = await P.giveFeedback(ann, { toId: bo.id, body: "Thank you for the cover", kind: "PRAISE" });
        assert.ok(!(await P.listFeedback(lead)).items.some(x => x.id === toBo.id));
    }));

    await t.test("the audit log pages without gaps, for HR and admins of this organization only", async () => {
        const region = regionOf(org);
        const at = new Date("2027-05-05T10:00:00Z");
        await inOrg(async () => {
            // The same instant for every row, so only the id can order them.
            await prisma.auditLog.createMany({ data: Array.from({ length: 120 }, (_, i) => ({ actorId: admin.id, action: "test.paged", entityType: "Test", entityId: `${i}`, data: { token: "very-secret" }, createdAt: at })) });
            await assert.rejects(A.listAuditLog(lead, region, {}), status(403));
            await assert.rejects(A.auditOptions(ann), status(403));
            await assert.rejects(A.exportAuditCsv(lead, region, {}), status(403));
            await assert.rejects(A.listAuditLog(hr, region, {}, "nonsense"), status(400));
            await assert.rejects(A.listAuditLog(hr, region, { from: "2027-05-06", to: "2027-05-05" }), status(400));
            const seen = new Set<string>();
            let cursor: string | null = null, pages = 0;
            do {
                const page: Awaited<ReturnType<typeof A.listAuditLog>> = await A.listAuditLog(hr, region, { action: "test.paged" }, cursor);
                page.items.forEach(i => seen.add(i.entityId));
                cursor = page.nextCursor;
                pages++;
            } while (cursor);
            assert.deepEqual([seen.size, pages], [120, 3]);
            assert.equal((await A.listAuditLog(hr, region, { action: "test.paged", to: "2027-05-04" })).items.length, 0);
            const csv = await A.exportAuditCsv(hr, region, { action: "test.paged" });
            assert.equal(csv.trim().split("\r\n").length, 121);
            assert.ok(!csv.includes("very-secret"));
            assert.equal((await A.listAuditLog(hr, region, { action: "audit.exported" })).items.length, 1);
        });
        await other.inOrg(async () => assert.equal((await A.listAuditLog(other.users.admin, regionOf(other.org), { action: "test.paged" })).items.length, 0));
    });

    await root.$disconnect();
});

test("due and expiry dates reach the right people", dbTest, async () => {
    const { prisma } = await import("@/lib/prisma");
    const { homeOverview } = await import("@/services/home");
    const { createTask, updateTask } = await import("@/services/tasks");
    const { uploadDocument } = await import("@/services/documents");
    const { org, users: { admin, emp, peer }, inOrg } = await makeOrg("dates", { emp: {}, peer: {} });
    const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    await inOrg(async () => {
        const project = await prisma.project.create({ data: { key: "DUE", name: "Dates", ownerId: admin.id } });
        const task = await createTask(admin, { title: "Late one", projectId: project.id, assigneeId: emp.id, dueDate: inDays(-3) });
        const file = (name: string) => new File(["x"], name, { type: "text/plain" });
        const soon = await uploadDocument(admin, { file: file("visa.txt"), title: "Visa", category: "ID_PROOF", userId: emp.id, expiresAt: inDays(10) });
        await uploadDocument(admin, { file: file("later.txt"), title: "Later", category: "ID_PROOF", userId: emp.id, expiresAt: inDays(90) });

        const titles = async (who: typeof emp) => {
            const home = await homeOverview(who, org);
            assert.equal(home.incomplete, false, "every source loaded");
            return JSON.stringify(home);
        };
        const mine = await titles(emp);
        assert.ok(mine.includes("Late one") && mine.includes(`expiry:${soon.id}`) && !mine.includes("Later"));
        assert.ok((await titles(admin)).includes(`expiry:${soon.id}`), "HR sees it too");
        assert.ok(!(await titles(peer)).includes("Visa"), "colleagues don't");

        assert.equal((await updateTask(emp, task.id, { dueDate: null })).dueDate, null);
        assert.equal((await updateTask(emp, task.id, { title: "Renamed" })).title, "Renamed");
        await updateTask(emp, task.id, { dueDate: "2027-02-01" });
        assert.equal((await updateTask(emp, task.id, { priority: "HIGH" })).dueDate?.toISOString().slice(0, 10), "2027-02-01", "an unrelated change keeps the date");
    });
});
