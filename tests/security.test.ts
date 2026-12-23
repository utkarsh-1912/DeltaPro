import test from "node:test";
import assert from "node:assert/strict";
import { isSingleTenantIssuer, ssoEmailIsVerified } from "@/lib/sso";
import { clientIp } from "@/server/rate-limit";
import { decryptJson, encryptJson, needsReencryption, signToken, verifyToken } from "@/integrations/crypto";
import { createCipheriv, createHash, randomBytes } from "node:crypto";

const TENANT = "https://login.microsoftonline.com/11111111-2222-3333-4444-555555555555/v2.0";
process.env.AUTH_SECRET = "auth-secret-for-tests-only-0123456789";

test("SSO emails count only when the provider has proven them", () => {
    assert.equal(ssoEmailIsVerified("google", { email_verified: true }), true);
    assert.equal(ssoEmailIsVerified("google", { email_verified: false }), false);
    assert.equal(ssoEmailIsVerified("google", undefined), false);
    assert.equal(ssoEmailIsVerified("microsoft-entra-id", { email: "ceo@victim.com" }, "https://login.microsoftonline.com/common/v2.0"), false);
    assert.equal(ssoEmailIsVerified("microsoft-entra-id", {}, undefined), false);
    assert.equal(ssoEmailIsVerified("microsoft-entra-id", { xms_edov: true }, undefined), true);
    assert.equal(ssoEmailIsVerified("microsoft-entra-id", {}, TENANT), true);
    assert.equal(ssoEmailIsVerified("other", { email_verified: true }), false);
    assert.equal(isSingleTenantIssuer("https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0"), false);
    assert.equal(isSingleTenantIssuer("https://evil.example/11111111-2222-3333-4444-555555555555/v2.0"), false);
});

test("a forged x-forwarded-for entry does not change the client address", () => {
    assert.equal(clientIp(new Headers({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" })), "203.0.113.9");
    assert.equal(clientIp(new Headers()), null);
});

test("signed tokens reject tampering, expiry and a missing secret", () => {
    const t = signToken({ purpose: "signup", email: "a@b.co" }, 60);
    assert.equal(verifyToken<any>(t)?.email, "a@b.co");
    const forged = Buffer.from(JSON.stringify({ purpose: "signup", email: "admin@b.co", exp: 9e9 })).toString("base64url") + "." + t.split(".")[1];
    assert.equal(verifyToken(forged), null);
    assert.equal(verifyToken(signToken({}, -1)), null);
    const secret = process.env.AUTH_SECRET;
    delete process.env.AUTH_SECRET;
    assert.throws(() => signToken({}, 60));
    process.env.AUTH_SECRET = secret;
});

test("connector credentials need their own key and survive an AUTH_SECRET rotation", () => {
    const legacy = (secret: string) => {
        const iv = randomBytes(12);
        const c = createCipheriv("aes-256-gcm", createHash("sha256").update(secret).digest(), iv);
        const enc = Buffer.concat([c.update(JSON.stringify({ token: "old" })), c.final()]);
        return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
    };
    delete process.env.INTEGRATIONS_ENCRYPTION_KEY;
    assert.throws(() => encryptJson({ a: 1 }), /INTEGRATIONS_ENCRYPTION_KEY/);
    process.env.INTEGRATIONS_ENCRYPTION_KEY = process.env.AUTH_SECRET;
    assert.throws(() => encryptJson({ a: 1 }), /different/);
    process.env.INTEGRATIONS_ENCRYPTION_KEY = "integration-key-for-tests-0123456789ab";
    const old = legacy(process.env.AUTH_SECRET!);
    assert.equal(needsReencryption(old), true);
    assert.deepEqual(decryptJson(old), { token: "old" });
    const fresh = encryptJson(decryptJson(old));
    assert.equal(needsReencryption(fresh), false);
    process.env.AUTH_SECRET = "rotated-auth-secret-0123456789-abcdef";
    assert.deepEqual(decryptJson(fresh), { token: "old" });
    assert.throws(() => decryptJson(old));
});
