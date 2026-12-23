import test from "node:test";
import assert from "node:assert/strict";
import { BlockedUrlError, checkUrl, isPublicAddress, publicLookup, safeFetch } from "@/integrations/safe-fetch";
import { failure, networkFailure } from "@/integrations/http";

test("only public addresses count as public", () => {
    for (const a of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
        "::1", "::", "fc00::1", "fd12::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "nonsense", ""]) assert.equal(isPublicAddress(a), false, a);
    for (const a of ["8.8.8.8", "172.32.0.1", "100.128.0.1", "2606:4700::1111", "2a00:1450::1"]) assert.equal(isPublicAddress(a), true, a);
});

test("addresses are refused by how they are written", () => {
    for (const u of ["http://example.com", "https://user:pw@example.com", "https://example.com:8443", "https://localhost", "https://localhost.", "https://db", "https://metadata.google.internal", "https://printer.local",
        "https://127.0.0.1", "https://2130706433", "https://0x7f.1", "https://0177.0.0.1", "https://127.1", "https://[::1]", "https://[::ffff:7f00:1]", "https://169.254.169.254/latest/meta-data", "file:///etc/passwd", "gopher://x.com", "not a url", ""]) {
        assert.throws(() => checkUrl(u), BlockedUrlError, u);
    }
    assert.equal(checkUrl("https://hooks.example.com/a?b=c").hostname, "hooks.example.com");
    assert.equal(checkUrl("https://example.com:443/x").hostname, "example.com");
});

test("a name that points inside is refused, even when only one answer does", async () => {
    const via = (answers: string[], all = true) => new Promise<any>((ok, no) =>
        publicLookup("rebind.example", { all }, (e, a) => (e ? no(e) : ok(a)), ((_h: string, _o: unknown, cb: any) => cb(null, answers.map(address => ({ address, family: address.includes(":") ? 6 : 4 })))) as never));
    await assert.rejects(via(["127.0.0.1"]));
    await assert.rejects(via(["8.8.8.8", "10.0.0.5"]));
    await assert.rejects(via(["fd00::1"]));
    await assert.rejects(via([]));
    assert.equal((await via(["8.8.8.8"])).length, 1);
    assert.equal(await via(["8.8.8.8"], false), "8.8.8.8");
});

test("the guard runs before any connection, and errors give nothing away", async () => {
    await assert.rejects(safeFetch("https://127.0.0.1/"), /public internet/);
    const f = await failure(new Response("root:x:0:0 secret", { status: 500 }), "Webhook");
    assert.ok(!f.ok && !/secret/.test(f.error) && f.retryable);
    const n = networkFailure(new Error("connect ECONNREFUSED 10.0.0.5:5432"), "Webhook");
    assert.ok(!n.ok && !/10\.0|5432/.test(n.error));
});
