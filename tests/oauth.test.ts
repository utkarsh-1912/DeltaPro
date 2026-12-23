import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { dbTest, makeOrg, run, status } from "./helpers";

const RESOURCE = "http://localhost:9002/api/mcp";
const REDIRECT = "https://assistant.example.com/callback";
const CLIENT = `https://assistant.example.com/oauth/${run}.json`;
const oauthError = (code: string) => (e: any) => e.code === code || (console.error("expected", code, "got", e), false);

test("redirect addresses match exactly, except a port on this computer", async () => {
    const { redirectMatches, isRedirectUri } = await import("@/services/oauth/clients");
    const registered = [REDIRECT, "http://127.0.0.1/done"];
    assert.ok(redirectMatches(registered, REDIRECT));
    assert.ok(redirectMatches(registered, "http://127.0.0.1:51234/done"));
    for (const bad of [`${REDIRECT}/`, `${REDIRECT}?x=1`, "https://assistant.example.com:444/callback", "https://evil.example.com/callback", "http://assistant.example.com/callback",
        "https://assistant.example.com/callback#x", "http://127.0.0.1:51234/other", "http://127.0.0.1.evil.example.com/done", "http://user@127.0.0.1:1/done", "not a url"]) assert.equal(redirectMatches(registered, bad), false, bad);
    for (const bad of ["javascript:alert(1)", "http://example.com/cb", "data:text/html,x"]) assert.equal(isRedirectUri(bad), false, bad);
});

test("a role and an organization's rule both narrow what can be asked", async () => {
    const { permittedScopes, SCOPE_NAMES } = await import("@/services/oauth/scopes");
    assert.ok(!permittedScopes("USER", SCOPE_NAMES).includes("leave:approve"));
    assert.ok(permittedScopes("PM", SCOPE_NAMES).includes("leave:approve"));
    assert.deepEqual(permittedScopes("ADMIN", ["profile:read"]), ["profile:read"]);
    assert.deepEqual(permittedScopes("ADMIN", []), []);
});

test("only our own pages can approve", async () => {
    const { assertSameOrigin } = await import("@/services/oauth/origin");
    const post = (headers: Record<string, string>) => new Request("http://localhost:9002/api/oauth/authorize", { method: "POST", headers, body: "{}" });
    assert.doesNotThrow(() => assertSameOrigin(post({ origin: "http://localhost:9002", "content-type": "application/json" })));
    assert.throws(() => assertSameOrigin(post({ "content-type": "application/json" })), status(403));
    assert.throws(() => assertSameOrigin(post({ origin: "https://evil.example.com", "content-type": "application/json" })), status(403));
    assert.throws(() => assertSameOrigin(post({ origin: "http://localhost:9002", "content-type": "text/plain" })), status(403));
});

test("connecting an assistant", dbTest, async t => {
    const { prisma, rootPrisma: root } = await import("@/lib/prisma");
    const A = await import("@/services/oauth/authorize");
    const C = await import("@/services/oauth/connections");
    const T = await import("@/services/oauth/tokens");
    const { org, users, inOrg } = await makeOrg("oauth", { ann: {}, bo: {} });
    const other = await makeOrg("oauthother", {});
    const { admin, ann, bo } = users;

    // A fresh copy of the app's description, so nothing is fetched.
    const metadata = { client_id: CLIENT, client_name: "Test Assistant", redirect_uris: [REDIRECT] };
    await root.oAuthClient.create({ data: { id: CLIENT, metadata, expiresAt: new Date(Date.now() + 3_600_000) } });

    const ask = (person: any, verifier: string, change: Record<string, string> = {}) => A.describeRequest(person, org, new URLSearchParams({
        response_type: "code", client_id: CLIENT, redirect_uri: REDIRECT, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
        resource: RESOURCE, scope: "profile:read schedule:read", state: "s1", ...change,
    }), "browser-1");
    const secret = () => randomBytes(32).toString("base64url");
    const getCode = (person: any, scope = "profile:read schedule:read") => inOrg(async () => {
        const verifier = secret();
        const shown = await ask(person, verifier, { scope });
        assert.equal(shown.status, "ask");
        if (shown.status !== "ask") throw new Error("unreachable");
        const { redirectTo } = await A.decide(person, "browser-1", { request: shown.request, approve: true, scopes: shown.scopes.map(s => s.scope) });
        const url = new URL(redirectTo);
        assert.equal(url.origin + url.pathname, REDIRECT);
        assert.equal(url.searchParams.get("iss"), "http://localhost:9002");
        assert.equal(url.searchParams.get("state"), "s1");
        return { code: url.searchParams.get("code")!, verifier };
    });
    const exchange = (code: string, verifier: string, change: Record<string, string> = {}) =>
        T.tokenRequest(new URLSearchParams({ grant_type: "authorization_code", client_id: CLIENT, redirect_uri: REDIRECT, resource: RESOURCE, code, code_verifier: verifier, ...change }));
    const refresh = (token: string, change: Record<string, string> = {}) => T.tokenRequest(new URLSearchParams({ grant_type: "refresh_token", client_id: CLIENT, resource: RESOURCE, refresh_token: token, ...change }));
    const connect = async (person: any, scope?: string) => { const { code, verifier } = await getCode(person, scope); return exchange(code, verifier); };
    const allow = (maxScopes: string[]) => inOrg(() => C.setClientRule(admin, org, { clientId: CLIENT, allowed: true, maxScopes }));

    await t.test("an app is blocked until an admin allows it, and only an admin can", async () => {
        assert.equal((await inOrg(() => ask(ann, secret()))).status, "blocked");
        await assert.rejects(inOrg(() => C.setClientRule(ann, org, { clientId: CLIENT, allowed: true, maxScopes: ["profile:read"] })), status(403));
        await inOrg(() => A.askForClient(ann, CLIENT));
        assert.deepEqual((await inOrg(() => C.listConnections(admin, org))).admin!.waiting.map(w => w.clientId), [CLIENT]);
        await allow(["profile:read", "schedule:read", "leave:approve"]);
    });

    await t.test("the request itself is checked", async () => {
        await assert.rejects(inOrg(() => ask(ann, secret(), { redirect_uri: "https://evil.example.com/callback" })), status(400));
        for (const bad of [{ code_challenge_method: "plain" }, { resource: "https://other.example.com/api/mcp" }, { response_type: "token" }, { scope: "admin:all" }]) {
            assert.equal((await inOrg(() => ask(ann, secret(), bad as any))).status, "invalid", JSON.stringify(bad));
        }
    });

    await t.test("the answer belongs to one person and one browser", async () => {
        const shown = await inOrg(() => ask(ann, secret()));
        if (shown.status !== "ask") throw new Error("expected a consent page");
        const yes = { request: shown.request, approve: true, scopes: ["profile:read"] };
        await assert.rejects(inOrg(() => A.decide(bo, "browser-1", yes)), status(403));
        await assert.rejects(inOrg(() => A.decide(ann, "browser-2", yes)), status(403));
        await assert.rejects(inOrg(() => A.decide(ann, "browser-1", { ...yes, request: `${shown.request}x` })), status(403));
        await assert.rejects(inOrg(() => A.decide(ann, "browser-1", { ...yes, scopes: ["profile:read", "leave:approve"] })), status(403));
    });

    await t.test("tokens work, and only their hashes are kept", async () => {
        const tokens = await connect(ann);
        const caller = await T.callerFor(tokens.access_token);
        assert.equal(caller?.actor.id, ann.id);
        assert.deepEqual(caller?.tokenScopes, ["profile:read", "schedule:read"]);
        assert.equal(await T.callerFor(tokens.refresh_token), null);
        const rows = await root.oAuthToken.findMany({ where: { grantId: caller!.grantId } });
        assert.ok(!JSON.stringify(rows).includes(tokens.access_token) && !JSON.stringify(rows).includes(tokens.refresh_token));
    });

    await t.test("using a code twice ends the connection", async () => {
        const { code, verifier } = await getCode(ann);
        const tokens = await exchange(code, verifier);
        await assert.rejects(exchange(code, verifier), oauthError("invalid_grant"));
        assert.equal(await T.callerFor(tokens.access_token), null);
        await assert.rejects(refresh(tokens.refresh_token), oauthError("invalid_grant"));
    });

    await t.test("a wrong verifier, address or client gets nothing, and spends the code", async () => {
        for (const change of [{ code_verifier: secret() }, { redirect_uri: `${REDIRECT}/x` }]) {
            const { code, verifier } = await getCode(ann);
            await assert.rejects(exchange(code, verifier, change as any), oauthError("invalid_grant"));
            await assert.rejects(exchange(code, verifier), oauthError("invalid_grant"));
        }
        const { code, verifier } = await getCode(ann);
        await assert.rejects(exchange(code, verifier, { client_id: "https://evil.example.com/client.json" }), oauthError("invalid_grant"));
        await assert.rejects(exchange(code, verifier, { resource: "https://other.example.com" }), oauthError("invalid_target"));
        await root.oAuthCode.updateMany({ where: { hash: T.hashToken(code) }, data: { expiresAt: new Date(Date.now() - 1000) } });
        await assert.rejects(exchange(code, verifier), oauthError("invalid_grant"));
    });

    await t.test("two exchanges at once give at most one set of tokens", async () => {
        const { code, verifier } = await getCode(ann);
        const results = await Promise.allSettled([exchange(code, verifier), exchange(code, verifier)]);
        assert.ok(results.filter(r => r.status === "fulfilled").length <= 1);
    });

    await t.test("refresh tokens rotate, and reuse ends the family", async () => {
        const first = await connect(ann);
        await assert.rejects(refresh(first.refresh_token, { scope: "profile:read leave:approve" }), oauthError("invalid_scope"));
        const second = await refresh(first.refresh_token);
        assert.equal(await T.callerFor(first.access_token), null);
        assert.ok(await T.callerFor(second.access_token));
        await assert.rejects(refresh(first.refresh_token), oauthError("invalid_grant"));
        assert.equal(await T.callerFor(second.access_token), null);
        await assert.rejects(refresh(second.refresh_token), oauthError("invalid_grant"));
    });

    await t.test("a role limits what is offered, and losing it counts at once", async () => {
        const shown = await inOrg(() => ask(ann, secret(), { scope: "profile:read leave:approve" }));
        assert.deepEqual(shown.status === "ask" && shown.scopes.map(s => s.scope), ["profile:read"]);
        await root.user.update({ where: { id: bo.id }, data: { role: "PM" } });
        const tokens = await connect({ ...bo, role: "PM" }, "leave:approve");
        assert.ok((await T.callerFor(tokens.access_token))?.permitted.includes("leave:approve"));
        await root.user.update({ where: { id: bo.id }, data: { role: "USER" } });
        assert.ok(!(await T.callerFor(tokens.access_token))?.permitted.includes("leave:approve"));
    });

    await t.test("tokens stop for someone deactivated or moved to another organization", async () => {
        const tokens = await connect(bo);
        await root.user.update({ where: { id: bo.id }, data: { isActive: false } });
        assert.equal(await T.callerFor(tokens.access_token), null);
        await assert.rejects(refresh(tokens.refresh_token), oauthError("invalid_grant"));
        await root.user.update({ where: { id: bo.id }, data: { isActive: true } });

        const again = await connect(bo);
        await root.user.update({ where: { id: bo.id }, data: { organizationId: other.org.id } });
        assert.equal(await T.callerFor(again.access_token), null);
        await root.user.update({ where: { id: bo.id }, data: { organizationId: org.id } });
    });

    await t.test("people end their own connections, admins anyone's here, and nobody another organization's", async () => {
        const tokens = await connect(ann);
        const { grantId } = (await T.callerFor(tokens.access_token))!;
        assert.ok((await inOrg(() => C.listConnections(bo, org))).connections.every(c => c.mine));
        await assert.rejects(inOrg(() => C.revokeConnection(bo, grantId)), status(404));
        await assert.rejects(other.inOrg(() => C.revokeConnection(other.users.admin, grantId)), status(404));
        assert.ok(await T.callerFor(tokens.access_token));
        await inOrg(() => C.revokeConnection(admin, grantId));
        assert.equal(await T.callerFor(tokens.access_token), null);
    });

    await t.test("an app can sign itself out", async () => {
        const tokens = await connect(ann);
        await T.revokeRequest(new URLSearchParams({ token: tokens.refresh_token, client_id: "https://evil.example.com/client.json" }));
        assert.ok(await T.callerFor(tokens.access_token));
        await T.revokeRequest(new URLSearchParams({ token: tokens.refresh_token, client_id: CLIENT }));
        assert.equal(await T.callerFor(tokens.access_token), null);
    });

    await t.test("blocking an app ends every connection and leaves a trail", async () => {
        const tokens = await connect(ann);
        await inOrg(() => C.setClientRule(admin, org, { clientId: CLIENT, allowed: false, maxScopes: [] }));
        assert.equal(await T.callerFor(tokens.access_token), null);
        await assert.rejects(refresh(tokens.refresh_token), oauthError("invalid_grant"));
        assert.equal((await inOrg(() => ask(ann, secret()))).status, "blocked");
        const actions = new Set((await inOrg(() => prisma.auditLog.findMany({ where: { action: { startsWith: "oauth." } } }))).map(a => a.action));
        for (const a of ["oauth.client_allowed", "oauth.client_blocked", "oauth.granted", "oauth.revoked", "oauth.reuse_detected"]) assert.ok(actions.has(a), a);
    });

    await root.oAuthClient.deleteMany({ where: { id: CLIENT } });
    await root.$disconnect();
});
