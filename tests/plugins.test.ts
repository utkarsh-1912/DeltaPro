import test from "node:test";
import assert from "node:assert/strict";
import { dbTest, makeOrg, status } from "./helpers";

const manifest = (change: Record<string, unknown> = {}): any => ({
    schemaVersion: 1, id: "door-board", version: "1.0.0", name: "Door board", summary: "Shows who is away.", description: "Sends a line to a screen.", publisher: "Our team", category: "Build your own",
    permissions: [{ permission: "leave:read", reason: "To show who is away." }],
    hosts: ["screens.example.com"],
    settings: [{ key: "room", label: "Room", type: "text", scope: "config" }, { key: "token", label: "Token", type: "secret", scope: "credentials", required: true }],
    events: [{ type: "leave.approved", fields: ["user.name", "request.startDate"] }],
    actions: [{ event: "leave.approved", method: "POST", url: "https://screens.example.com/rooms/{{settings.room}}/lines?who={{data.user.name}}", headers: { Authorization: "Bearer {{secrets.token}}" }, body: { text: "{{data.user.name}} is away", from: "{{data.request.startDate}}" } }],
    dataSent: ["Name and first day of approved time off."],
    ...change,
});
const action = (change: Record<string, unknown>) => manifest({ actions: [{ ...manifest().actions[0], ...change }] });
const event = (name: string): any => ({ id: "e1", type: "leave.approved", version: 1, occurredAt: "2027-03-15T09:00:00.000Z", actor: null, subject: { type: "LeaveRequest", id: "r1" }, data: { user: { name, email: "ama@example.com" }, request: { startDate: "2027-03-15", reason: "private" } } });

test("every built-in plugin has a valid manifest", async () => {
    const { CATALOGUE } = await import("@/integrations/plugins/catalogue");
    for (const c of ["slack", "teams", "email", "google_calendar", "outlook", "zoho_people", "hris_webhook", "bamboohr", "jira", "github", "device", "scim", "webhook"]) assert.ok(CATALOGUE.some(m => m.connector === c), c);
});

test("a private manifest can only send what it names, to hosts it names", async () => {
    const { parseManifest } = await import("@/integrations/plugins/manifest");
    const ok = (m: unknown) => parseManifest(m, "private");
    assert.doesNotThrow(() => ok(manifest()));
    const bad: Record<string, unknown> = {
        "a host it didn't declare": action({ url: "https://evil.example.com/x" }),
        "a host that only starts the same": action({ url: "https://screens.example.com.evil.example.com/x" }),
        "a host behind a user name": action({ url: "https://screens.example.com@evil.example.com/x" }),
        "a host from a setting": action({ url: "https://{{settings.room}}/x" }),
        "plain http": action({ url: "http://screens.example.com/x" }),
        "an address inside": manifest({ hosts: ["127.0.0.1"] }),
        "a wildcard host": manifest({ hosts: ["*.example.com"] }),
        "a secret in the address": action({ url: "https://screens.example.com/{{secrets.token}}" }),
        "a secret in the body": action({ body: { t: "{{secrets.token}}" } }),
        "personal data in a header": action({ headers: { "X-Name": "{{data.user.name}}" } }),
        "a field it didn't list": action({ body: { t: "{{data.user.email}}" } }),
        "the Host header": action({ headers: { Host: "evil.example.com" } }),
        "a placeholder with code": action({ body: { t: "{{data.user.name || 1}}" } }),
        "a permission to change things": manifest({ permissions: [{ permission: "leave:read", reason: "x" }, { permission: "people:write", reason: "x" }] }),
        "an event without its permission": manifest({ permissions: [] }),
        "a built-in connector": manifest({ connector: "slack" }),
        "an unknown key": manifest({ script: "alert(1)" }),
    };
    for (const [what, m] of Object.entries(bad)) assert.throws(() => ok(m), what);
});

test("values are escaped for where they stand", async () => {
    const { parseManifest } = await import("@/integrations/plugins/manifest");
    const { buildRequest } = await import("@/integrations/connectors/plugin");
    const m = parseManifest(manifest(), "private");
    const name = 'Zoë "&admin=1#/../';
    const r = buildRequest(m, event(name), { room: "east wing" }, { token: "t0ken" })!;
    const url = new URL(r.url);
    assert.equal(url.hostname, "screens.example.com");
    assert.equal(url.pathname, "/rooms/east%20wing/lines");
    assert.deepEqual([...url.searchParams], [["who", name]]);
    assert.deepEqual(JSON.parse(r.init.body), { text: `${name} is away`, from: "2027-03-15" });
    assert.equal((r.init.headers as Record<string, string>).Authorization, "Bearer t0ken");
    assert.throws(() => buildRequest(m, event("Ama"), { room: ".." }, { token: "t" }));
    assert.throws(() => buildRequest(m, event("Ama"), { room: "a" }, { token: "t\r\nX-Evil: 1" }));
    // Even a manifest changed after it was checked can't reach another host.
    assert.throws(() => buildRequest({ ...m, hosts: ["other.example.com"] }, event("Ama"), { room: "a" }, { token: "t" }));
});

test("a digest ignores key order and notices everything else", async () => {
    const { parseManifest, digestOf, newAsks, asksFor } = await import("@/integrations/plugins/manifest");
    const m = parseManifest(manifest(), "private");
    assert.equal(digestOf(m), digestOf(parseManifest(Object.fromEntries(Object.entries(manifest()).reverse()), "private")));
    assert.notEqual(digestOf(m), digestOf(parseManifest(manifest({ version: "1.0.1" }), "private")));
    const more = parseManifest(manifest({ events: [{ type: "leave.approved", fields: ["user.name", "request.startDate", "request.reason"] }] }), "private");
    assert.deepEqual(newAsks(more, asksFor(m)), ["field:leave.approved:request.reason"]);
});

test("installing, updating, pausing and removing", dbTest, async t => {
    const { prisma, rootPrisma: root } = await import("@/lib/prisma");
    const S = await import("@/services/plugins");
    const M = await import("@/integrations/manage");
    const { DIGESTS } = await import("@/integrations/plugins/catalogue");
    const { org, users, inOrg } = await makeOrg("plugins", { ann: {} });
    const other = await makeOrg("pluginsother", {});
    const { admin, ann } = users;
    const input = { config: { url: "https://hooks.example.com/in" }, credentials: { secret: "shh-very-secret" }, events: ["leave.approved"] };
    const install = () => inOrg(() => S.installPlugin(admin, org, "webhooks", { digest: DIGESTS.get("webhooks")!, ...input }));

    await t.test("needs an admin, and the version that was shown", async () => {
        await assert.rejects(inOrg(() => S.installPlugin(ann, org, "webhooks", { digest: DIGESTS.get("webhooks")!, ...input })), status(403));
        await assert.rejects(inOrg(() => S.installPlugin(admin, org, "webhooks", { digest: "0".repeat(64), ...input })), status(409));
        await assert.rejects(inOrg(() => M.createIntegration(admin, org, { provider: "webhook", name: "Side door", ...input })), status(409));
    });

    await t.test("installs once, records what was agreed, and never returns secrets", async () => {
        const both = await Promise.allSettled([install(), install()]);
        assert.equal(both.filter(r => r.status === "fulfilled").length, 1);
        const p = await inOrg(() => S.getPlugin(admin, org, "webhooks"));
        assert.equal(p.install?.status, "ACTIVE");
        assert.equal(p.connections.length, 1);
        assert.ok(!JSON.stringify(p).includes(input.credentials.secret));
        const row = await inOrg(() => prisma.pluginInstall.findFirstOrThrow({ where: { key: "webhooks" } }));
        assert.ok(row.scopes.includes("permission:leave:read"));
        assert.equal((await other.inOrg(() => S.getPlugin(other.users.admin, other.org, "webhooks"))).install, null);
        await assert.rejects(other.inOrg(() => M.getIntegration(p.connections[0].id)), status(404));
    });

    await t.test("pausing stops it, and a connection can't be switched on around that", async () => {
        const paused = await inOrg(() => S.changePlugin(admin, org, "webhooks", { action: "pause" }));
        assert.equal(paused.connections[0].enabled, false);
        await assert.rejects(inOrg(() => M.updateIntegration(admin, org, paused.connections[0].id, { enabled: true })), status(409));
        await assert.rejects(inOrg(() => S.changePlugin(admin, org, "webhooks", { action: "pause" })), status(409));
        assert.equal((await inOrg(() => S.changePlugin(admin, org, "webhooks", { action: "resume" }))).connections[0].enabled, true);
    });

    await t.test("a built-in update that asks for more stops until agreed", async () => {
        await root.pluginInstall.updateMany({ where: { organizationId: org.id, key: "webhooks" }, data: { digest: "old", scopes: ["permission:leave:read"] } });
        const p = await inOrg(() => S.getPlugin(admin, org, "webhooks"));
        assert.equal(p.install?.status, "NEEDS_REVIEW");
        assert.equal(p.connections[0].enabled, false);
        assert.ok(p.permissions.some(x => x.isNew));
        await assert.rejects(inOrg(() => S.changePlugin(admin, org, "webhooks", { action: "resume" })), status(409));
        await assert.rejects(inOrg(() => S.changePlugin(admin, org, "webhooks", { action: "agree", digest: "0".repeat(64) })), status(409));
        const agreed = await inOrg(() => S.changePlugin(admin, org, "webhooks", { action: "agree", digest: p.digest }));
        assert.equal(agreed.install?.status, "ACTIVE");
        assert.equal(agreed.connections[0].enabled, true);
    });

    await t.test("an update that asks for nothing new just applies", async () => {
        await root.pluginInstall.updateMany({ where: { organizationId: org.id, key: "webhooks" }, data: { digest: "old", version: "0.9.0" } });
        const p = await inOrg(() => S.getPlugin(admin, org, "webhooks"));
        assert.equal(p.install?.status, "ACTIVE");
        assert.equal(p.install?.version, p.version);
    });

    await t.test("removing deletes the settings and secrets, and says so", async () => {
        await inOrg(() => M.createIntegration(admin, org, { provider: "webhook", name: "Second", ...input }));
        const { notes } = await inOrg(() => S.removePlugin(admin, "webhooks"));
        assert.ok(notes.some(n => /secrets/.test(n)));
        assert.equal(await inOrg(() => prisma.integration.count({ where: { provider: "webhook" } })), 0);
        assert.equal(await inOrg(() => prisma.pluginInstall.count({ where: { key: "webhooks" } })), 0);
        await assert.rejects(inOrg(() => S.removePlugin(admin, "webhooks")), status(404));
    });

    await t.test("private plugins stay in their organization and need a higher version to change", async () => {
        const values = { config: {}, credentials: { token: "t0ken-secret" } };
        const save = (m: any, digest: string) => inOrg(() => S.savePrivatePlugin(admin, org, { manifest: m, digest, ...values }));
        await assert.rejects(inOrg(() => S.checkPrivatePlugin(admin, org, action({ url: "https://evil.example.com/x" }))), status(400));
        await assert.rejects(inOrg(() => S.checkPrivatePlugin(admin, org, manifest({ id: "slack" }))), status(400));
        const { key, digest } = await inOrg(() => S.checkPrivatePlugin(admin, org, manifest()));
        assert.ok(!JSON.stringify(await save(manifest(), digest)).includes("t0ken-secret"));
        await assert.rejects(save(manifest(), digest), status(409));
        await assert.rejects(other.inOrg(() => S.getPlugin(other.users.admin, other.org, key)), status(404));

        const more = manifest({ version: "1.1.0", hosts: ["screens.example.com", "more.example.com"] });
        const p = await save(more, (await inOrg(() => S.checkPrivatePlugin(admin, org, more))).digest);
        assert.equal(p.install?.status, "NEEDS_REVIEW");
        assert.equal(p.connections[0].enabled, false);
        await inOrg(() => S.removePlugin(admin, key));
        assert.equal(await inOrg(() => prisma.integration.count({ where: { provider: "plugin" } })), 0);
    });

    await t.test("it leaves a trail", async () => {
        const actions = new Set((await inOrg(() => prisma.auditLog.findMany({ where: { action: { startsWith: "plugin." } } }))).map(a => a.action));
        for (const a of ["plugin.installed", "plugin.updated", "plugin.agreed", "plugin.paused", "plugin.resumed", "plugin.removed"]) assert.ok(actions.has(a), a);
    });

    await root.$disconnect();
});
