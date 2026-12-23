import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { dbTest, makeOrg, run, status } from "./helpers";

const URL_ = "http://localhost:9002/api/mcp";
const CLIENT = `https://assistant.example.com/mcp/${run}.json`;

test("no tool reaches pay, bank, tax, documents, reviews or administration", async () => {
    const { TOOLS } = await import("@/services/mcp/tools");
    const { SCOPE_NAMES } = await import("@/services/oauth/scopes");
    assert.equal(new Set(TOOLS.map(t => t.name)).size, TOOLS.length);
    for (const t of TOOLS) {
        assert.ok(SCOPE_NAMES.includes(t.scope), t.name);
        assert.ok(!/salary|payroll|payslip|bank|tax|document|review|admin/i.test(t.name), t.name);
        assert.equal(t.writes, /This does not make the change/.test(t.description), `${t.name} says whether it changes anything`);
    }
});

test("the MCP server and confirming changes", dbTest, async t => {
    const { rootPrisma: root } = await import("@/lib/prisma");
    const { handleMcp } = await import("@/services/mcp/server");
    const { hashToken, newSecret } = await import("@/services/oauth/tokens");
    const P = await import("@/services/pending-actions");
    const W = await import("@/services/workspace");
    const { createTask, updateTask } = await import("@/services/tasks");
    const { SCOPE_NAMES } = await import("@/services/oauth/scopes");

    const { org, users, inOrg } = await makeOrg("mcp", { lead: { role: "PM" }, ann: { manager: "lead" }, bo: {} });
    const other = await makeOrg("mcpother", { zed: {} });
    const { admin, lead, ann, bo } = users;
    const rule = (o: typeof org, by: any) => root.apiClientRule.create({ data: { organizationId: o.id, clientId: CLIENT, allowed: true, maxScopes: SCOPE_NAMES, decidedById: by.id } });
    await rule(org, admin);
    await rule(other.org, other.users.admin);

    const tokenFor = async (person: any, scopes: string[], organizationId = org.id) => {
        const grant = await root.oAuthGrant.create({ data: { organizationId, userId: person.id, clientId: CLIENT, clientName: "Test Assistant", scopes, resource: URL_ } });
        const token = newSecret("access");
        await root.oAuthToken.create({ data: { hash: hashToken(token), grantId: grant.id, kind: "ACCESS", scopes, familyId: randomUUID(), expiresAt: new Date(Date.now() + 600_000) } });
        return token;
    };
    const send = async (token: string | null, method: string, params: unknown = {}, headers: Record<string, string> = {}) => {
        const res = await handleMcp(new Request(URL_, {
            method: "POST",
            headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        }));
        const text = await res.text();
        // A stream carries the same JSON after "data: ".
        const json = text.startsWith("{") ? text : text.split("\n").find(l => l.startsWith("data: {"))?.slice(6);
        return { status: res.status, headers: res.headers, body: json ? JSON.parse(json) : null };
    };
    const call = (token: string, name: string, args: unknown = {}) => send(token, "tools/call", { name, arguments: args });

    await t.test("without a valid token the answer says where to sign in", async () => {
        const none = await send(null, "tools/list");
        assert.equal(none.status, 401);
        assert.match(none.headers.get("www-authenticate") ?? "", /resource_metadata="http:\/\/localhost:9002\/\.well-known\/oauth-protected-resource\/api\/mcp"/);
        const bad = await send(newSecret("access"), "tools/list");
        assert.equal(bad.status, 401);
        assert.match(bad.headers.get("www-authenticate") ?? "", /invalid_token/);
    });

    await t.test("other websites can't use it from a browser", async () => {
        assert.equal((await send(await tokenFor(ann, ["profile:read"]), "tools/list", {}, { origin: "https://evil.example.com" })).status, 403);
    });

    await t.test("tools follow the role, and reads only touch the person's own organization", async () => {
        const names = async (token: string) => (await send(token, "tools/list")).body.result.tools.map((x: any) => x.name) as string[];
        const annToken = await tokenFor(ann, SCOPE_NAMES);
        assert.ok(!(await names(annToken)).includes("decide_leave"));
        assert.ok((await names(await tokenFor(lead, SCOPE_NAMES))).includes("decide_leave"));

        const me = await call(annToken, "get_profile");
        assert.equal(me.body.result.structuredContent.name, "ann");
        assert.equal(me.body.result.structuredContent.organization, org.name);
        assert.deepEqual((await call(annToken, "find_colleagues", { query: "zed" })).body.result.structuredContent.people, []);
        assert.equal((await call(await tokenFor(other.users.zed, SCOPE_NAMES, other.org.id), "find_colleagues", { query: "zed" })).body.result.structuredContent.people.length, 1);
    });

    await t.test("a scope the person didn't give asks for it", async () => {
        const res = await call(await tokenFor(ann, ["profile:read"]), "get_schedule");
        assert.equal(res.status, 403);
        assert.match(res.headers.get("www-authenticate") ?? "", /insufficient_scope/);
    });

    const project = await inOrg(() => W.createProject(lead, { name: "Night market", key: "NIM" }));
    const client = { id: CLIENT, name: "Test Assistant" };
    const idOf = (url: string) => url.split("/").pop()!;
    const tasks = () => root.task.count({ where: { projectId: project.id } });

    await t.test("a change only waits, and its owner alone can confirm it, once", async () => {
        const res = await call(await tokenFor(ann, ["tasks:write"]), "create_task", { project: "NIM", title: "Order lanterns" });
        const out = res.body.result.structuredContent;
        assert.equal(out.status, "waiting_for_confirmation");
        assert.equal(await tasks(), 0);
        const id = idOf(out.confirmUrl);
        await assert.rejects(inOrg(() => P.getPending(bo, id)), status(404));
        await assert.rejects(inOrg(() => P.decidePending(admin, id, true)), status(404));
        await assert.rejects(other.inOrg(() => P.getPending(other.users.admin, id)), status(404));

        const both = await Promise.allSettled([1, 2].map(() => inOrg(() => P.decidePending(ann, id, true))));
        assert.equal(both.filter(r => r.status === "fulfilled").length, 1);
        for (const r of both) if (r.status === "rejected") assert.equal(r.reason.status, 409);
        assert.equal(await tasks(), 1);
        await assert.rejects(inOrg(() => P.decidePending(ann, id, true)), status(409));
    });

    const prepare = () => inOrg(async () => idOf((await P.propose(ann, client, "task.create", { project: "NIM", title: "Second" })).confirmUrl));

    await t.test("an expired or dismissed change does nothing", async () => {
        const before = await tasks();
        const late = await prepare();
        await root.pendingAction.update({ where: { id: late }, data: { expiresAt: new Date(Date.now() - 1000) } });
        await assert.rejects(inOrg(() => P.decidePending(ann, late, true)), status(409));
        const no = await prepare();
        await inOrg(() => P.decidePending(ann, no, false));
        await assert.rejects(inOrg(() => P.decidePending(ann, no, true)), status(409));
        assert.equal(await tasks(), before);
    });

    await t.test("a change is dropped when the situation moved on", async () => {
        const task = await inOrg(() => createTask(ann, { title: "Hang signs", projectId: project.id, assigneeId: ann.id }));
        const id = await inOrg(async () => idOf((await P.propose(ann, client, "task.status", { task: task.key, status: "DONE" })).confirmUrl));
        await inOrg(() => updateTask(ann, task.id, { status: "REVIEW" }));
        await assert.rejects(inOrg(() => P.decidePending(ann, id, true)), status(409));
        assert.equal((await root.task.findUniqueOrThrow({ where: { id: task.id } })).status, "REVIEW");
    });

    await t.test("blocking the app also stops what was already waiting", async () => {
        const before = await tasks(), id = await prepare();
        await root.apiClientRule.updateMany({ where: { organizationId: org.id, clientId: CLIENT }, data: { allowed: false } });
        await assert.rejects(inOrg(() => P.decidePending(ann, id, true)), status(403));
        assert.equal(await tasks(), before);
    });

    await root.$disconnect();
});
