import test, { mock } from "node:test";
import assert from "node:assert/strict";

import { dbTest, run, status } from "./helpers";

const domain = `co-${run}.example`;
const mail = (n: string) => `${n}@${domain}`;
const PW = "correct horse battery";
let ip = 0;
const newIp = () => `198.51.${run.charCodeAt(0)}.${++ip}-${run}`;

test("account security", dbTest, async t => {
    const { rootPrisma: db } = await import("@/lib/prisma");
    const A = await import("@/services/accounts");
    const { createEmployee } = await import("@/services/users");
    const { createOrganization, updateOrganization } = await import("@/services/organizations");
    const { runWithTenant } = await import("@/server/context");
    const { hit } = await import("@/server/rate-limit");
    // Links from account emails are only written to the log in development, when no sender is set up.
    (process.env as Record<string, string>).NODE_ENV = "development";
    const sent: string[] = [];
    mock.method(console, "log", (m: string) => { sent.push(String(m)); });
    const lastLink = () => sent.at(-1)!.match(/#token=([\w.~%-]+)/)?.[1] ?? "";
    const user = (email: string) => db.user.findUnique({ where: { email } });

    await t.test("sign-up creates nothing until the emailed link is used", async () => {
        process.env.AUTH_ADMIN_EMAILS = mail("boss");
        const orgs = await db.organization.count();
        await A.requestSignup({ name: "Boss", email: mail("boss"), company: "Real Co" }, newIp());
        assert.equal(await user(mail("boss")), null);
        assert.equal(await db.organization.count(), orgs);
        assert.equal(await A.checkCredentials(mail("boss"), PW, newIp()), null);

        const token = lastLink();
        const done = await A.completeSignup(token, PW, newIp());
        assert.equal(done.organization.created, true);
        const u = await user(mail("boss"));
        assert.equal(u!.role, "ADMIN");
        assert.ok(u!.emailVerified);
        assert.ok(await A.checkCredentials(mail("boss"), PW, newIp()));
        await assert.rejects(A.completeSignup(token, "another password", newIp()), status(409));
    });

    await t.test("a sign-up token can't be swapped for another kind of token", async () => {
        const { signToken } = await import("@/integrations/crypto");
        await assert.rejects(A.completeSignup(signToken({ integrationId: "x", email: mail("x") }, 60), PW, newIp()), status(400));
    });

    await t.test("signing up with a taken email looks the same and changes nothing", async () => {
        const before = await user(mail("boss"));
        await A.requestSignup({ name: "Evil", email: mail("boss") }, newIp());
        assert.match(sent.at(-1)!, /already have a DeltaPro account/);
        assert.equal((await user(mail("boss")))!.passwordHash, before!.passwordHash);
    });

    await t.test("two submits of one link make one account and no stray organization", async () => {
        const orgs = await db.organization.count();
        await A.requestSignup({ name: "Twin", email: `twin@other-${run}.example` }, newIp());
        const token = lastLink();
        const r = await Promise.allSettled([A.completeSignup(token, PW, newIp()), A.completeSignup(token, PW, newIp())]);
        assert.equal(r.filter(x => x.status === "fulfilled").length, 1);
        assert.equal(await db.organization.count(), orgs + 1);
    });

    await t.test("provisioning an AUTH_ADMIN_EMAILS address does not grant ADMIN", async () => {
        process.env.AUTH_ADMIN_EMAILS = mail("future-admin");
        const org = await createOrganization(`Attacker ${run}`);
        await runWithTenant(org.id, () => createEmployee(null, { email: mail("future-admin"), password: PW }));
        const u = await user(mail("future-admin"));
        assert.equal(u!.role, "USER");
        assert.equal(u!.emailVerified, null);
    });

    await t.test("SSO refuses unproven emails, and removes a password planted before proof", async () => {
        const email = mail("future-admin");
        assert.equal(await A.authorizeSso("microsoft-entra-id", email, { email }), "/login?error=EmailNotVerified");
        assert.ok((await user(email))!.passwordHash, "a refused identity changes nothing");
        assert.equal(await A.authorizeSso("google", email.toUpperCase(), { email_verified: true }), true);
        const u = await user(email);
        assert.equal(u!.passwordHash, null);
        assert.ok(u!.emailVerified);
        assert.equal(await A.checkCredentials(email, PW, newIp()), null);
        // A password set by the proven owner stays.
        assert.equal(await A.authorizeSso("google", mail("boss"), { email_verified: true }), true);
        assert.ok((await user(mail("boss")))!.passwordHash);
    });

    await t.test("turning sign-up off also covers SSO and links already sent", async () => {
        await A.requestSignup({ name: "Late", email: mail("late") }, newIp());
        const token = lastLink();
        process.env.AUTH_ALLOW_SIGNUP = "false";
        await assert.rejects(A.completeSignup(token, PW, newIp()), status(403));
        assert.equal(await A.authorizeSso("google", mail("stranger"), { email_verified: true }), "/login?error=SignupClosed");
        delete process.env.AUTH_ALLOW_SIGNUP;
    });

    await t.test("a password reset proves the address and works once", async () => {
        const email = mail("future-admin");
        await A.requestPasswordReset(email, newIp());
        const token = lastLink();
        await A.completePasswordReset(token, "brand new password", newIp());
        assert.ok(await A.checkCredentials(email, "brand new password", newIp()));
        await assert.rejects(A.completePasswordReset(token, "again again", newIp()), status(400));
    });

    await t.test("only a confirmed address at a domain can claim it", async () => {
        const attacker = await createOrganization(`Squatter ${run}`);
        const u = await runWithTenant(attacker.id, () => createEmployee(null, { email: `me@squat-${run}.example`, role: "ADMIN" }, { emailVerified: true }));
        await assert.rejects(runWithTenant(attacker.id, () => updateOrganization(u, attacker.id, { domain: `bigcorp-${run}.example`, allowDomainJoin: true })), status(403));
        const own = await runWithTenant(attacker.id, () => updateOrganization(u, attacker.id, { domain: `squat-${run}.example`, allowDomainJoin: true }));
        assert.equal(own.allowDomainJoin, true);
        await A.requestSignup({ name: "Colleague", email: `new@squat-${run}.example` }, newIp());
        const joined = await A.completeSignup(lastLink(), PW, newIp());
        assert.equal(joined.organization.id, attacker.id);
        assert.equal((await user(`new@squat-${run}.example`))!.role, "USER");
    });

    await t.test("password guessing is limited without locking out the owner elsewhere", async () => {
        const attackerIp = newIp();
        for (let i = 0; i < 10; i++) assert.equal(await A.checkCredentials(mail("boss"), "wrong", attackerIp), null);
        await assert.rejects(A.checkCredentials(mail("boss"), PW, attackerIp), status(429));
        assert.ok(await A.checkCredentials(mail("boss"), PW, newIp()));
    });

    await t.test("limits count parallel attempts exactly and reset after the window", async () => {
        const limit = { name: `t-${run}`, max: 5, windowSeconds: 5 };
        const waits = await Promise.all(Array.from({ length: 12 }, () => hit(limit, "k")));
        assert.equal(waits.filter(w => w === 0).length, 5);
        await new Promise(r => setTimeout(r, 5200));
        assert.equal(await hit(limit, "k"), 0);
        const keys = await db.rateLimit.findMany();
        assert.ok(!keys.some(k => k.key.includes(domain)), "keys hold no emails");
    });

    await t.test("sign-up emails per address are limited", async () => {
        const email = mail("flood");
        for (let i = 0; i < 3; i++) await A.requestSignup({ name: "Flood", email }, newIp());
        await assert.rejects(A.requestSignup({ name: "Flood", email }, newIp()), status(429));
    });

    await db.$disconnect();
});
