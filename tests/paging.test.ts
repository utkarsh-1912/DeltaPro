import test from "node:test";
import assert from "node:assert/strict";
import { dbTest, makeOrg, run, status } from "./helpers";
import { containsText, pageInput, sortedBy, type PageInput } from "@/lib/paging";

const cursorOf = (...values: unknown[]) => Buffer.from(JSON.stringify(values)).toString("base64url");
/** Reads every page and returns the ids in order. `between` runs after the first page. */
async function walk(load: (page: PageInput) => Promise<{ items: { id: string }[]; nextCursor: string | null }>, limit: number, between?: () => Promise<unknown>) {
    const ids: string[] = [];
    let cursor: string | null = null;
    do {
        const page: Awaited<ReturnType<typeof load>> = await load({ cursor, limit });
        assert.ok(page.items.length <= limit);
        ids.push(...page.items.map(i => i.id));
        cursor = page.nextCursor;
        if (between) { await between(); between = undefined; }
    } while (cursor);
    return ids;
}

test("a page request and its cursor are checked before the database sees them", async () => {
    assert.deepEqual(pageInput("http://x/api?cursor=abc&limit=20"), { cursor: "abc", limit: 20 });
    for (const limit of ["0", "501", "2.5", "many", ""]) assert.throws(() => pageInput(`http://x/api?limit=${limit}`), status(400));
    const order = sortedBy({ field: "createdAt", dir: "desc", kind: "date" });
    const at = "2027-01-01T00:00:00.000Z";
    const ask = (cursor: string) => order.page({ cursor }, async () => []);
    await ask(cursorOf(at, "a"));
    for (const bad of ["nonsense", "%%%", cursorOf(at), cursorOf("soon", "a"), cursorOf(null, "a"), cursorOf(1, "a"), cursorOf(at, "a\0"), cursorOf("+275760-01-01T00:00:00.000Z", "a"), cursorOf(at, "a", "b"), cursorOf({}, "a")]) await assert.rejects(ask(bad), status(400));
    assert.equal(containsText("50%_a\\").contains, "50\\%\\_a\\\\");
});

test("lists page without gaps, repeats or other people's rows", dbTest, async t => {
    const { rootPrisma: root } = await import("@/lib/prisma");
    const E = await import("@/services/expenses");
    const I = await import("@/services/invoices");
    const Q = await import("@/services/attendance-queries");
    const W = await import("@/services/workspace");
    const T = await import("@/services/tasks");
    const A = await import("@/services/assets");
    const U = await import("@/services/users");
    const P = await import("@/services/performance");
    const L = await import("@/services/leave");
    const H = await import("@/services/home");
    const { org, users, inOrg } = await makeOrg("paging", { hr: { role: "HR" }, lead: { role: "PM" }, ann: { manager: "lead" }, bob: {} });
    const { admin, hr, lead, ann, bob } = users;
    const organizationId = org.id;
    const at = new Date("2027-01-10T09:00:00.000Z"), earlier = new Date("2027-01-09T09:00:00.000Z");
    const claim = (userId: string, createdAt: Date, extra: object = {}) => ({ organizationId, userId, title: "Taxi", category: "TRAVEL", amount: 10, currency: "KES", spentOn: at, createdAt, ...extra });

    await t.test("rows that share a timestamp, with new ones arriving between pages", () => inOrg(async () => {
        await root.expenseClaim.createMany({ data: [...Array(7).fill(claim(ann.id, at)), ...Array(4).fill(claim(ann.id, earlier))] });
        const before = (await root.expenseClaim.findMany({ where: { userId: ann.id }, select: { id: true } })).map(c => c.id);
        const load = (view: "mine" | "review", who: any) => async (p: PageInput) => { const r = await E.listExpenseClaims(who, view, p); return { items: r.claims, nextCursor: r.nextCursor }; };
        for (const limit of [1, 3, 50]) assert.deepEqual((await walk(load("mine", ann), limit)).sort(), [...before].sort());
        const seen = await walk(load("mine", ann), 3, () => root.expenseClaim.createMany({ data: [claim(ann.id, new Date("2027-01-11T09:00:00Z")), claim(ann.id, at)] }));
        assert.equal(new Set(seen).size, seen.length, "nothing twice");
        assert.ok(before.every(id => seen.includes(id)), "nothing skipped");
        const oldestFirst = await walk(load("review", lead), 4);
        assert.deepEqual([oldestFirst.length, new Set(oldestFirst).size], [13, 13]);
    }));

    await t.test("totals cover every claim, and a page never leaves the viewer's scope", () => inOrg(async () => {
        await root.expenseClaim.createMany({ data: [claim(bob.id, at, { amount: 5 }), claim(lead.id, at, { status: "APPROVED", amount: 7 })] });
        const page = await E.listExpenseClaims(lead, "review", { limit: 2 });
        assert.deepEqual([page.claims.length, page.toReview, page.totals], [2, 13, [{ status: "SUBMITTED", currency: "KES", amount: 130, count: 13 }]]);
        const next = await E.listExpenseClaims(lead, "team", { cursor: cursorOf("2030-01-01T00:00:00.000Z", "z") });
        assert.equal(next.claims.length, 14);
        assert.ok(next.claims.every(c => c.userId === ann.id || c.userId === lead.id));
        assert.ok((await E.listExpenseClaims(bob, "mine", { cursor: next.nextCursor ?? page.nextCursor })).claims.every(c => c.userId === bob.id));
        await assert.rejects(E.listExpenseClaims(ann, "mine", { cursor: "nonsense" }), status(400));
    }));

    await t.test("invoices: the filter pages, the totals don't", () => inOrg(async () => {
        const invoice = (n: number, s: string, userId = ann.id) => ({ organizationId, userId, number: String(n), periodStart: at, periodEnd: at, currency: "KES", lines: [], total: 100, status: s as any, createdAt: at });
        await root.contractorInvoice.createMany({ data: [invoice(1, "PAID"), invoice(2, "SUBMITTED"), invoice(3, "SUBMITTED"), invoice(4, "DRAFT"), invoice(5, "REJECTED"), invoice(6, "SUBMITTED", hr.id)] });
        const open = await I.listInvoices(hr, "open", { limit: 1 });
        assert.deepEqual([open.invoices.length, open.count, open.totals.find(x => x.status === "PAID")!.amount], [1, 4, 100]);
        const seen = await walk(async p => { const r = await I.listInvoices(hr, "open", p); return { items: r.invoices, nextCursor: r.nextCursor }; }, 2);
        assert.deepEqual([seen.length, new Set(seen).size], [4, 4]);
        assert.equal((await I.listInvoices(hr, "waiting")).count, 2, "not your own");
        assert.deepEqual((await I.listInvoices(ann, "waiting")).invoices.map(i => i.number), ["5"]);
        assert.equal((await I.listInvoices(bob, "all")).count, 0);
    }));

    await t.test("attendance: sessions, corrections and the queue", () => inOrg(async () => {
        const log = (userId: string, loginTime: Date) => ({ organizationId, userId, loginTime, logoutTime: new Date(loginTime.getTime() + 3600_000), status: "LOGGED_OUT" });
        await root.attendanceLog.createMany({ data: [...Array(5).fill(log(ann.id, at)), log(bob.id, at)] });
        const range = { start: earlier, end: new Date("2027-01-12T00:00:00Z") };
        const team = (who: any) => async (p: PageInput) => { const r = await Q.listTeamLogs(who, range, p); return { items: r.logs, nextCursor: r.nextCursor }; };
        const [reports, everyone] = [await walk(team(lead), 2), await walk(team(hr), 2)];
        assert.deepEqual([reports.length, new Set(reports).size, everyone.length, new Set(everyone).size], [5, 5, 6, 6]);
        const open = await root.attendanceLog.create({ data: { organizationId, userId: ann.id, loginTime: new Date("2027-01-20T08:00:00Z") } });
        assert.equal((await Q.listPersonLogs(ann, null, range, { limit: 2 })).logs[0].id, open.id, "the open session comes with the first page");
        const own: string[] = [];
        let cursor: string | null = null;
        do { const r: Awaited<ReturnType<typeof Q.listPersonLogs>> = await Q.listPersonLogs(ann, null, range, { cursor, limit: 2 }); own.push(...r.logs.map(l => l.id)); cursor = r.nextCursor; } while (cursor);
        assert.deepEqual([own.length, new Set(own).size], [6, 6]);

        const fix = (userId: string, s = "PENDING") => ({ organizationId, userId, type: "CLOCK_IN", date: at, reason: "Forgot", status: s, createdAt: at });
        await root.attendanceRequest.createMany({ data: [fix(ann.id), fix(ann.id), fix(ann.id, "APPROVED"), fix(bob.id), fix(lead.id)] });
        const queue = await Q.listRegularizations(lead, { waiting: true }, { limit: 1 });
        assert.deepEqual([queue.items.length, queue.total], [1, 2]);
        assert.equal((await Q.listRegularizations(hr, { waiting: true })).total, 4);
        assert.equal((await Q.listRegularizations(ann, { waiting: true })).total, 0);
        assert.equal((await walk(p => Q.listRegularizations(ann, { userId: ann.id }, p), 2)).length, 3);
        await assert.rejects(Q.listRegularizations(ann, { userId: bob.id }), status(403));
    }));

    await t.test("leave: my requests, what is current, and what waits for a decision", () => inOrg(async () => {
        const leave = (userId: string, startDate: Date, s = "PENDING") => ({ organizationId, userId, type: "VACATION", startDate, endDate: startDate, status: s as any, createdAt: at });
        await root.leaveRequest.createMany({ data: [...Array(5).fill(leave(ann.id, at)), leave(ann.id, earlier, "APPROVED"), leave(ann.id, at, "CANCELLED"), leave(bob.id, at)] });
        const mine = await walk(p => L.listLeaveRequests(ann, ann.id, {}, p), 2);
        assert.deepEqual([mine.length, new Set(mine).size], [7, 7]);
        assert.equal((await L.listLeaveRequests(ann, ann.id, { current: true })).items.length, 6);
        assert.equal((await L.listLeaveRequests(ann, ann.id, { current: true, endsFrom: at })).items.length, 5);
        const first = await L.listApprovals(lead, { limit: 2 });
        assert.deepEqual([first.items.length, first.total], [2, 5]);
        const queue = await walk(p => L.listApprovals(lead, p), 2);
        assert.deepEqual([queue.length, new Set(queue).size], [5, 5]);
        const last = (await L.listApprovals(hr)).items.at(-1)!;
        assert.deepEqual((await L.listApprovals(hr, { id: last.id, limit: 1 })).items.map(r => r.id), [last.id]);
        assert.deepEqual((await L.listApprovals(ann)).items, []);
    }));

    await t.test("tasks: filters and counts run over everything", () => inOrg(async () => {
        const project = await root.project.create({ data: { organizationId, key: "PG", name: "Paging", ownerId: admin.id } });
        const task = (n: number, extra: object = {}) => ({ organizationId, projectId: project.id, key: `PG-${n}`, title: `Order ${n}`, reporterId: admin.id, updatedAt: at, ...extra });
        await root.task.createMany({ data: [...Array.from({ length: 60 }, (_, i) => task(i + 1, { assigneeId: ann.id })), ...Array.from({ length: 6 }, (_, i) => task(i + 100, { status: "DONE", priority: "HIGH" })), task(200, { title: "100% cotton shirts", priority: "HIGH" })] });
        const done = await W.listTasks({ status: "DONE" }, { limit: 4 });
        const total = (r: typeof done, s?: string) => r.counts.filter(c => !s || c.status === s).reduce((n, c) => n + c.count, 0);
        assert.deepEqual([done.items.length, total(done), total(done, "DONE")], [4, 67, 6]);
        const all = await walk(p => W.listTasks({}, p), 7);
        assert.deepEqual([all.length, new Set(all).size], [67, 67]);
        assert.equal((await W.listTasks({ status: "open" }, { limit: 500 })).items.length, 61);
        assert.deepEqual((await W.listTasks({ q: "100%" })).items.map(x => x.key), ["PG-200"], "a % is a character, not a wildcard");
        assert.equal(total(await W.listTasks({ assigneeIds: ["nobody"], priorities: ["HIGH"], projectIds: [project.id] })), 7);
        assert.equal(total(await W.listTasks({ assigneeIds: [ann.id, "nobody"] })), 67);
        assert.equal((await T.createTask(admin, { title: "Next", projectId: project.id })).key, "PG-201");
        assert.equal((await W.openTasksOf(ann.id)).total, 60);
        const home = await H.homeOverview(ann, await root.organization.findUniqueOrThrow({ where: { id: org.id } }));
        assert.ok(home.total >= 60 && home.items.length === 40 && !home.incomplete);
    }));

    await t.test("assets: search, counts and costs", () => inOrg(async () => {
        const asset = (n: number, extra: object = {}) => ({ organizationId, tag: `LAP-000${n}`, name: "ThinkPad", category: "LAPTOP", cost: 100, currency: "KES", ...extra });
        await root.asset.createMany({ data: [asset(1), asset(2), asset(3, { status: "RETIRED" }), asset(4, { status: "ASSIGNED", assignedToId: ann.id })] });
        const page = await A.listAssets(hr, { status: "AVAILABLE" }, { limit: 1 });
        assert.deepEqual([page.items.length, page.counts, page.costs], [1, { AVAILABLE: 2, RETIRED: 1, ASSIGNED: 1 }, [{ currency: "KES", amount: 300 }]]);
        assert.deepEqual((await A.listAssets(hr, { q: "ann" })).items.map(a => a.tag), ["LAP-0004"], "by the person who has it");
        assert.equal((await walk(p => A.listAssets(hr, {}, p), 3)).length, 4);
        const own = await A.listAssets(ann);
        assert.deepEqual([own.items.length, own.counts], [1, { ASSIGNED: 1 }]);
    }));

    await t.test("directory: every filter, right counts, and people without a name", () => inOrg(async () => {
        const westlands = await root.location.create({ data: { organizationId, name: "Westlands", country: "KE", timezone: "Africa/Nairobi", currency: "KES" } });
        await U.updateEmployee(hr, ann.id, { department: "Design", locationId: westlands.id, workerType: "CONTRACTOR", designation: "Lead illustrator" });
        await U.updateEmployee(hr, bob.id, { department: "Design", status: "TERMINATED" });
        await root.user.createMany({ data: [...[1, 2, 3].map(n => ({ organizationId, email: `nameless${n}@paging-${run}.example`, name: null })), ...[1, 2].map(n => ({ organizationId, email: `same${n}@paging-${run}.example`, name: "Same Name" }))] });
        const everyone = await walk(p => U.listEmployees(hr, {}, p), 2);
        assert.deepEqual([everyone.length, new Set(everyone).size], [10, 10]);
        const count = async (f: Parameters<typeof U.listEmployees>[1], who = hr) => (await U.listEmployees(who, f, { limit: 1 })).total;
        assert.deepEqual([await count({ department: "Design" }), await count({ department: "unset" }), await count({ country: "KE" }), await count({ country: org.country })], [2, 8, 1, 9]);
        assert.deepEqual([await count({ workerType: "CONTRACTOR" }), await count({ workerType: "EMPLOYEE" })], [1, 9]);
        assert.deepEqual([await count({ status: "ACTIVE" }), await count({ status: "TERMINATED" }), await count({ status: "INACTIVE" })], [9, 1, 0]);
        assert.deepEqual([await count({ q: "kenya" }), await count({ q: "Illustrator west" }), await count({ q: "ann nobody" }), await count({ q: "same name" })], [1, 1, 0, 2]);
        assert.deepEqual([await count({ department: "Design" }, lead), await count({ status: "TERMINATED" }, lead)], [1, 0], "only HR finds people who left");
        const filters = await U.directoryFilters(hr);
        assert.deepEqual([filters.total, filters.departments, filters.countries.sort(), filters.statuses.sort()], [10, ["Design", "unset"], ["KE", org.country].sort(), ["ACTIVE", "TERMINATED"]]);
        assert.equal((await U.directoryFilters(lead)).total, 9);
        assert.deepEqual([(await U.peopleOptions(hr)).length, (await U.peopleOptions(lead)).length], [10, 9]);
        await assert.rejects(U.listEmployees(hr, {}, { cursor: cursorOf("only one") }), status(400));
    }));

    await t.test("goals and feedback", () => inOrg(async () => {
        const goal = (scope: string, s: string, progress: number) => ({ organizationId, ownerId: ann.id, title: "Ship", scope, status: s, progress, createdAt: at });
        await root.goal.createMany({ data: [goal("COMPANY", "COMPLETED", 100), goal("INDIVIDUAL", "AT_RISK", 20), goal("INDIVIDUAL", "ON_TRACK", 30), goal("TEAM", "OFF_TRACK", 50)] });
        const page = await P.listGoals(ann, { scope: "mine" }, { limit: 1 });
        assert.deepEqual([page.items.length, page.summary], [1, { total: 4, completed: 1, atRisk: 2, averageProgress: 50 }]);
        assert.equal(new Set(await walk(p => P.listGoals(ann, { scope: "mine" }, p), 1)).size, 4);
        const note = (fromId: string, toId: string, visibility: string) => ({ organizationId, fromId, toId, body: "Thanks", visibility, createdAt: at });
        await root.feedback.createMany({ data: [note(ann.id, bob.id, "PUBLIC"), note(ann.id, bob.id, "PRIVATE"), note(admin.id, hr.id, "PRIVATE"), note(bob.id, ann.id, "PRIVATE")] });
        assert.equal((await walk(p => P.listFeedback(ann, "all", p), 1)).length, 3);
        assert.deepEqual([(await P.listFeedback(ann, "to")).items.length, (await P.listFeedback(ann, "from")).items.length], [1, 2]);
        assert.equal((await walk(p => P.listFeedback(lead, "all", p), 1)).length, 2);
    }));
});
