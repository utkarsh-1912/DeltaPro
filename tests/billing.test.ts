import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { dbTest, makeOrg, run, status } from "./helpers";

const SECRET = "webhook-secret-for-tests";
Object.assign(process.env, { PADDLE_API_KEY: "pdl_sdbx_apikey_test", PADDLE_CLIENT_TOKEN: "test_token", PADDLE_WEBHOOK_SECRET: SECRET, PADDLE_PRICE_GROWTH: "pri_growth", PADDLE_PRICE_ENTERPRISE: "pri_ent" });

const sign = (body: string, ts = Math.floor(Date.now() / 1000), secret = SECRET) => `ts=${ts};h1=${createHmac("sha256", secret).update(`${ts}:${body}`).digest("hex")}`;

/** A stand-in for Paddle that remembers subscriptions and transactions. */
const subs = new Map<string, any>();
const txns = new Map<string, any>();
const calls: { method: string; path: string; body: any; host: string; headers: any }[] = [];
let broken: (path: string) => { status: number; code: string } | "down" | null = () => null;
let hold: Promise<void> | null = null;
let n = 0;
globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input), path = url.pathname, method = init.method ?? "GET", body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ method, path, body, host: url.host, headers: init.headers });
    const answer = (data: unknown, code = 200) => Response.json(code < 400 ? { data } : { error: { code: data, detail: "private detail" }, meta: { request_id: "r1" } }, { status: code });
    const failure = broken(path);
    if (failure === "down") throw new TypeError("fetch failed");
    if (failure) return answer(failure.code, failure.status);
    const [, kind, id, more] = path.split("/");
    if (kind === "transactions" && method === "POST") {
        const t = { id: `txn_${run}${++n}`, status: "draft", subscription_id: null, items: body.items, custom_data: body.custom_data };
        txns.set(t.id, t);
        return answer(t, 201);
    }
    if (kind === "transactions") return id ? answer(txns.get(id)) : answer([...txns.values()].filter(t => t.subscription_id === url.searchParams.get("subscription_id")));
    if (kind === "subscriptions" && subs.has(id)) {
        if (method === "PATCH") subs.set(id, { ...subs.get(id), items: body.items.map((i: any) => ({ price: { id: i.price_id }, quantity: i.quantity })) });
        const answered = structuredClone(subs.get(id));
        if (hold && method === "GET") await hold;
        return answer(answered);
    }
    if (kind === "prices") return answer({ unit_price: { amount: id === "pri_growth" ? "550" : "900", currency_code: id === "pri_growth" ? "USD" : "JPY" }, billing_cycle: { interval: "month", frequency: 1 } });
    if (kind === "customers" && more === "portal-sessions") return answer({ urls: { general: { overview: "https://portal/overview" }, subscriptions: [{ id: body.subscription_ids[0], update_subscription_payment_method: "https://portal/card", cancel_subscription: "https://portal/cancel" }] } }, 201);
    return answer("not_found", 404);
}) as typeof fetch;

const makeSub = (seats = 5, price = "pri_growth", more = {}) => {
    const id = `sub_${run}${++n}`;
    subs.set(id, { id, status: "active", customer_id: "ctm_1", items: [{ price: { id: price }, quantity: seats }], current_billing_period: { ends_at: "2027-01-31T00:00:00Z" }, scheduled_change: null, ...more });
    return id;
};
/** The customer pays: Paddle turns the transaction into a subscription. */
const pay = (txn: string) => {
    const t = txns.get(txn);
    const id = makeSub(t.items[0].quantity, t.items[0].price_id);
    Object.assign(t, { status: "completed", subscription_id: id });
    return id;
};

test("webhook signatures", async () => {
    const { verifySignature } = await import("@/services/paddle");
    const body = '{"a":1}', now = Math.floor(Date.now() / 1000), hash = (s: string) => s.split("h1=")[1];
    assert.ok(verifySignature(body, sign(body), SECRET));
    assert.ok(verifySignature(body, `ts=${now};h1=${hash(sign(body, now, "old"))};h1=${hash(sign(body, now))}`, SECRET), "while the secret is rotated");
    assert.ok(verifySignature(body, sign(body, now - 2 * 86400), SECRET), "a late retry");
    for (const bad of [null, "", "ts=;h1=", `ts=${now}`, sign(body, now, "wrong"), sign(body + " "), sign(body, now - 4 * 86400), sign(body, now + 3600), sign(body, now).replace(`ts=${now}`, `ts=${now - 1}`)]) {
        assert.equal(verifySignature(body, bad, SECRET), false, String(bad));
    }
});

test("prices come from Paddle in the currency's own decimals, or not at all", async () => {
    const { getPrice } = await import("@/services/paddle");
    assert.deepEqual(await getPrice("pri_growth"), { amount: 5.5, currency: "USD" });
    assert.deepEqual(await getPrice("pri_ent"), { amount: 900, currency: "JPY" });
    const before = calls.length;
    await getPrice("pri_growth");
    assert.equal(calls.length, before, "cached");
    assert.equal(calls[0].host, "sandbox-api.paddle.com");
    broken = () => "down";
    assert.equal(await getPrice("pri_other"), null);
    broken = () => null;
});

test("subscriptions", dbTest, async t => {
    const { rootPrisma: root } = await import("@/lib/prisma");
    const B = await import("@/services/billing");
    const { getOrganization, updateOrganization } = await import("@/services/organizations");
    const { JOBS } = await import("@/services/jobs");

    const event = (id: string, type = "subscription.updated", extra = {}) => {
        const body = JSON.stringify({ event_id: "evt", event_type: type, occurred_at: "2026-01-01T00:00:00Z", data: { id, ...extra } });
        return B.handleWebhook(body, sign(body));
    };
    /** An organization on Starter, the way a customer begins. */
    const starter = async (label: string, people = {}) => {
        const made = await makeOrg(label, people);
        await root.organization.update({ where: { id: made.org.id }, data: { plan: "STARTER" } });
        const org = async () => root.organization.findUniqueOrThrow({ where: { id: made.org.id } });
        const state = async () => { const o = await org(); return [o.plan, o.seatLimit]; };
        const row = () => root.subscription.findUnique({ where: { organizationId: made.org.id } });
        const buy = async (seats = 5, plan: "GROWTH" | "ENTERPRISE" = "GROWTH") => (await made.inOrg(async () => B.startCheckout(made.users.admin, await org(), { plan, seats }))).transactionId;
        const change = (plan: "GROWTH" | "ENTERPRISE", seats: number) => made.inOrg(async () => B.changeSubscription(made.users.admin, await org(), { plan, seats }));
        const subscribe = async (seats = 5) => { const id = pay(await buy(seats)); await event(id, "subscription.created"); return id; };
        const notes = () => root.notification.count({ where: { userId: made.users.admin.id, type: "alert" } });
        return { ...made, state, row, buy, change, subscribe, notes, current: org };
    };

    await t.test("a checkout we started gives the plan, once, however often Paddle says so", async () => {
        const a = await starter("pay", { hr: { role: "HR" } });
        await getOrganization(a.org.id); // cached on Starter
        const id = await a.subscribe(7);
        assert.deepEqual(await a.state(), ["GROWTH", 7]);
        assert.equal((await getOrganization(a.org.id))?.plan, "GROWTH", "the cache is cleared");
        await event(id); await event(id, "subscription.created");
        assert.equal(await root.auditLog.count({ where: { organizationId: a.org.id, action: "organization.plan_changed" } }), 1);
        const seen = await a.inOrg(() => B.billingOverview());
        assert.equal(seen.on && seen.subscription?.seats, 7);
        await assert.rejects(a.buy(), status(409));
        await assert.rejects(a.inOrg(() => updateOrganization(a.users.admin, a.org.id, { plan: "STARTER" })), status(409));
        await assert.rejects(a.inOrg(async () => B.startCheckout(a.users.hr, await a.current(), { plan: "GROWTH", seats: 5 })), status(403));
        await assert.rejects(a.inOrg(() => B.openPortal(a.users.hr, "card")), status(403));
        assert.equal((await a.inOrg(() => B.openPortal(a.users.admin, "card"))).url, "https://portal/card");
        assert.equal((await a.inOrg(() => B.openPortal(a.users.admin, "overview"))).url, "https://portal/overview");
    });

    await t.test("bad signatures, unknown events and strangers' checkouts change nothing", async () => {
        const a = await starter("forge");
        const body = JSON.stringify({ event_type: "subscription.created", data: { id: makeSub() } });
        await assert.rejects(B.handleWebhook(body, sign(body, undefined, "wrong")), status(401));
        await assert.rejects(B.handleWebhook("not json", sign("not json")), status(400));
        const before = calls.length;
        await event("txn_1", "transaction.completed");
        assert.equal(calls.length, before);
        // Opened with our browser token, naming someone else's organization.
        const custom_data = { organization_id: a.org.id, organizationId: a.org.id };
        const forged = makeSub(500, "pri_ent", { custom_data });
        txns.set(`txn_forged${run}`, { id: `txn_forged${run}`, status: "completed", subscription_id: forged, custom_data });
        await event(forged, "subscription.created", { custom_data });
        assert.deepEqual([await a.state(), await a.row()], [["STARTER", null], null]);
    });

    await t.test("each organization confirms only its own checkouts", async () => {
        const a = await starter("mine"), b = await starter("theirs");
        const txn = await a.buy();
        assert.equal(await a.inOrg(() => B.confirmCheckout(txn)), "open");
        txns.get(txn).status = "paid";
        assert.equal(await a.inOrg(() => B.confirmCheckout(txn)), "paid");
        await assert.rejects(a.buy(), status(409), "a payment is on its way");
        pay(txn);
        await assert.rejects(b.inOrg(() => B.confirmCheckout(txn)), status(404));
        assert.equal(await a.inOrg(() => B.confirmCheckout(txn)), "done");
        assert.deepEqual([await a.state(), await b.state()], [["GROWTH", 5], ["STARTER", null]]);
    });

    await t.test("overdue keeps the plan and says so once; paused and canceled end it", async () => {
        const a = await starter("states");
        const id = await a.subscribe();
        subs.get(id).status = "past_due";
        await event(id); await event(id);
        assert.deepEqual([await a.state(), await a.notes()], [["GROWTH", 5], 1]);
        await assert.rejects(a.change("GROWTH", 6), status(409));
        subs.get(id).status = "paused";
        await event(id); await event(id);
        assert.deepEqual([await a.state(), await a.notes()], [["STARTER", null], 2]);
        subs.get(id).status = "active";
        await event(id);
        assert.deepEqual(await a.state(), ["GROWTH", 5]);
        subs.get(id).scheduled_change = { action: "cancel", effective_at: "2027-01-31T00:00:00Z" };
        await event(id);
        assert.equal((await a.row())?.endsAt?.toISOString(), "2027-01-31T00:00:00.000Z");
        assert.deepEqual(await a.state(), ["GROWTH", 5]);
        await assert.rejects(a.change("GROWTH", 6), status(409));
        Object.assign(subs.get(id), { status: "canceled", scheduled_change: null });
        await event(id, "subscription.canceled");
        assert.deepEqual([await a.state(), await a.notes()], [["STARTER", null], 3]);
        // An old event arriving last still reads today's state.
        await event(id, "subscription.activated");
        assert.deepEqual(await a.state(), ["STARTER", null]);
        // They can subscribe again.
        const again = await a.subscribe(9);
        assert.deepEqual([await a.state(), (await a.row())?.id], [["GROWTH", 9], again]);
        await event(id);
        assert.deepEqual([await a.state(), (await a.row())?.id], [["GROWTH", 9], again], "the ended one stays ended");
    });

    await t.test("an answer read earlier never overwrites a newer one", async () => {
        const a = await starter("race");
        const id = await a.subscribe(5);
        let release!: () => void;
        hold = new Promise(r => { release = r; });
        const slow = event(id); // reads 5 seats, then waits
        while (!calls.at(-1)?.path.endsWith(id)) await new Promise(r => setTimeout(r, 5));
        hold = null;
        await new Promise(r => setTimeout(r, 5));
        subs.get(id).items[0].quantity = 8;
        await event(id);
        release();
        await slow;
        assert.deepEqual(await a.state(), ["GROWTH", 8]);
        await Promise.all([event(id), event(id), event(id)]);
        assert.deepEqual(await a.state(), ["GROWTH", 8]);
    });

    await t.test("seats cover everyone active, and changes send Paddle the whole list", async () => {
        const a = await starter("seats", { b: {}, c: {} });
        await assert.rejects(a.buy(2), status(409));
        await assert.rejects(a.buy(0), status(400));
        await assert.rejects(a.buy(201), status(409));
        await assert.rejects(a.change("GROWTH", 5), status(409), "nothing to change yet");
        const id = await a.subscribe(3);
        subs.get(id).items.push({ price: { id: "pri_support" }, quantity: 1 });
        await assert.rejects(a.change("GROWTH", 2), status(409));
        await a.change("ENTERPRISE", 4);
        const sent = calls.findLast(c => c.method === "PATCH")!.body;
        assert.deepEqual(sent.items, [{ price_id: "pri_ent", quantity: 4 }, { price_id: "pri_support", quantity: 1 }]);
        assert.equal(sent.proration_billing_mode, "prorated_immediately");
        assert.deepEqual(await a.state(), ["ENTERPRISE", 4]);
        const patches = () => calls.filter(c => c.method === "PATCH").length, before = patches();
        await a.change("ENTERPRISE", 4);
        assert.equal(patches(), before, "the same again is not charged");
        subs.get(id).status = "trialing";
        await assert.rejects(a.change("GROWTH", 4), status(409));
        await a.change("ENTERPRISE", 5);
        assert.equal(calls.findLast(c => c.method === "PATCH")!.body.proration_billing_mode, "do_not_bill");
    });

    await t.test("a refused card or an outage leaves the plan alone and leaks nothing", async () => {
        const a = await starter("refused");
        const id = await a.subscribe();
        let patching = false;
        broken = p => (p.endsWith(id) && calls.at(-1)?.method === "PATCH" ? ((patching = true), { status: 400, code: "subscription_payment_declined" }) : null);
        await assert.rejects(a.change("GROWTH", 9), (e: any) => e.status === 402 && !/private/.test(e.message));
        assert.ok(patching);
        broken = () => "down";
        await assert.rejects(event(id), status(502)); // not a 200, so Paddle tries again
        broken = () => null;
        assert.deepEqual(await a.state(), ["GROWTH", 5]);
    });

    await t.test("unknown prices change nothing, and a second subscription doesn't replace the first", async () => {
        const a = await starter("twice");
        const t1 = await a.buy(5), t2 = await a.buy(6);
        const first = pay(t1), second = pay(t2);
        await event(first); await event(second);
        assert.deepEqual([(await a.row())?.id, await a.state()], [first, ["GROWTH", 5]]);
        assert.equal(await a.inOrg(() => B.confirmCheckout(t2)), "review");
        subs.get(first).items[0].price.id = "pri_unknown";
        await event(first);
        assert.deepEqual(await a.state(), ["GROWTH", 5]);
        // Once the first has ended at Paddle, the second counts, even if that webhook never came.
        subs.get(first).status = "canceled"; // still at a price we no longer list
        await event(second);
        assert.deepEqual([(await a.row())?.id, await a.state()], [second, ["GROWTH", 6]]);
    });

    await t.test("a plan set by hand is never changed by billing", async () => {
        const a = await starter("hand");
        const txn = await a.buy();
        await root.organization.update({ where: { id: a.org.id }, data: { plan: "ENTERPRISE", seatLimit: 40 } });
        await assert.rejects(a.buy(), status(409));
        await event(pay(txn));
        await JOBS.billing();
        assert.deepEqual([await a.state(), await a.row()], [["ENTERPRISE", 40], null]);
        // After a subscription has ended, too.
        const b = await starter("handlater");
        const id = await b.subscribe();
        subs.get(id).status = "canceled";
        await event(id);
        await root.organization.update({ where: { id: b.org.id }, data: { plan: "ENTERPRISE" } });
        await event(id);
        assert.deepEqual(await b.state(), ["ENTERPRISE", null]);
    });

    await t.test("the daily job repairs what webhooks missed, one failure at a time", async () => {
        const a = await starter("joba"), b = await starter("jobb"), c = await starter("jobc");
        const lost = await a.subscribe(), bad = await b.subscribe();
        subs.get(lost).status = "canceled";
        pay(await c.buy(4));
        broken = p => (p.endsWith(bad) ? { status: 500, code: "internal_error" } : null);
        const out: any = await JOBS.billing();
        broken = () => null;
        assert.ok(out.failed >= 1 && out.checked > out.failed);
        assert.deepEqual([await a.state(), await b.state(), await c.state()], [["STARTER", null], ["GROWTH", 5], ["GROWTH", 4]]);
    });

    await t.test("off until every setting is there", async () => {
        const a = await starter("off");
        const key = process.env.PADDLE_PRICE_GROWTH;
        delete process.env.PADDLE_PRICE_GROWTH;
        await assert.rejects(a.buy(), status(503));
        assert.equal((await a.inOrg(() => B.billingOverview())).on, false);
        assert.deepEqual(await JOBS.billing(), { checked: 0, failed: 0 });
        process.env.PADDLE_PRICE_GROWTH = key;
    });
});
