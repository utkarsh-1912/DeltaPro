import { createHash, randomBytes, randomUUID } from "node:crypto";
import { OAuthTokenKind, type Prisma } from "@prisma/client";
import { prisma, rootPrisma } from "@/lib/prisma";
import { audit } from "@/lib/activity";
import { runWithTenant } from "@/server/context";
import { LIMITS, clientIp, hit } from "@/server/rate-limit";
import { safeEqual } from "@/integrations/crypto";
import { liveGrant, type Access } from "./access";
import { isOurResource } from "./origin";
import { isScope, type ScopeName } from "./scopes";

export const CODE_SECONDS = 60;
const ACCESS_SECONDS = 10 * 60;
const REFRESH_SECONDS = 30 * 24 * 3600;

/** An error in the shape OAuth clients expect (RFC 6749, section 5.2). */
class OAuthRequestError extends Error {
    constructor(public code: "invalid_request" | "invalid_grant" | "invalid_client" | "invalid_scope" | "invalid_target" | "unsupported_grant_type", message: string, public status = 400) {
        super(message);
    }
}

const sha256 = (value: string, encoding: "hex" | "base64url") => createHash("sha256").update(value).digest(encoding);
export const hashToken = (value: string) => sha256(value, "hex");
/** 256 random bits. The prefix lets secret scanners recognise a leaked one. */
export const newSecret = (kind: "code" | "access" | "refresh") => `dp_${kind}_${randomBytes(32).toString("base64url")}`;
const later = (seconds: number) => new Date(Date.now() + seconds * 1000);

/** One change to a grant's tokens at a time, so a revocation can't slip in between a check and an issue. */
const lockGrant = (tx: Prisma.TransactionClient, id: string) => tx.$queryRaw`SELECT 1 AS locked FROM "OAuthGrant" WHERE id = ${id} FOR UPDATE`;

async function revokeAll(tx: Prisma.TransactionClient, grantId: string) {
    const now = new Date();
    await tx.oAuthGrant.updateMany({ where: { id: grantId, revokedAt: null }, data: { revokedAt: now } });
    await tx.oAuthToken.updateMany({ where: { grantId, revokedAt: null }, data: { revokedAt: now } });
    await tx.oAuthCode.updateMany({ where: { grantId, usedAt: null }, data: { usedAt: now } });
}

/** Ends a connection for good. Also used by Connected apps. */
export async function revokeGrantTokens(grantId: string) {
    await rootPrisma.$transaction(async tx => {
        await lockGrant(tx, grantId);
        await revokeAll(tx, grantId);
    });
}

type Issued = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string };

async function issue(tx: Prisma.TransactionClient, grantId: string, scopes: string[], familyId: string): Promise<Issued> {
    const access = newSecret("access"), refresh = newSecret("refresh");
    await tx.oAuthToken.createMany({
        data: [
            { hash: hashToken(access), grantId, kind: OAuthTokenKind.ACCESS, scopes, familyId, expiresAt: later(ACCESS_SECONDS) },
            { hash: hashToken(refresh), grantId, kind: OAuthTokenKind.REFRESH, scopes, familyId, expiresAt: later(REFRESH_SECONDS) },
        ],
    });
    await tx.oAuthGrant.update({ where: { id: grantId }, data: { lastUsedAt: new Date() } });
    return { access_token: access, token_type: "Bearer", expires_in: ACCESS_SECONDS, refresh_token: refresh, scope: scopes.join(" ") };
}

function need(form: URLSearchParams, name: string): string {
    const value = form.get(name);
    if (!value) throw new OAuthRequestError("invalid_request", `${name} is missing.`);
    return value;
}

const badGrant = (message: string) => new OAuthRequestError("invalid_grant", message);
const suspicious = (organizationId: string, userId: string, grantId: string, what: string) =>
    runWithTenant(organizationId, () => audit(prisma, userId, "oauth.reuse_detected", "OAuthGrant", grantId, { what }));

async function exchangeCode(form: URLSearchParams): Promise<Issued> {
    const hash = hashToken(need(form, "code"));
    const clientId = need(form, "client_id"), redirectUri = need(form, "redirect_uri"), verifier = need(form, "code_verifier");
    if (!isOurResource(need(form, "resource"))) throw new OAuthRequestError("invalid_target", "resource must be the address of this MCP server.");

    const row = await rootPrisma.oAuthCode.findUnique({ where: { hash }, include: { grant: true } });
    if (!row || row.grant.clientId !== clientId) throw badGrant("This code is not valid.");
    const access = await liveGrant(row.grant);

    // The code is spent before anything about it is checked, so a wrong guess can't be repeated.
    // A null result still commits, which is what makes the revocation stick.
    const outcome = await rootPrisma.$transaction(async tx => {
        await lockGrant(tx, row.grantId);
        const spent = await tx.oAuthCode.updateMany({ where: { hash, usedAt: null }, data: { usedAt: new Date() } });
        if (!spent.count) {
            await revokeAll(tx, row.grantId);
            return "reused" as const;
        }
        const grant = await tx.oAuthGrant.findUnique({ where: { id: row.grantId }, select: { revokedAt: true } });
        const proven = /^[A-Za-z0-9._~-]{43,128}$/.test(verifier) && safeEqual(sha256(verifier, "base64url"), row.challenge);
        if (!grant || grant.revokedAt || !access || row.expiresAt <= new Date() || !proven || row.redirectUri !== redirectUri) return null;
        return issue(tx, row.grantId, row.scopes, randomUUID());
    });
    if (outcome === "reused") await suspicious(row.grant.organizationId, row.grant.userId, row.grantId, "code");
    if (!outcome || outcome === "reused") throw badGrant("This code is not valid. Start again.");
    return outcome;
}

async function refresh(form: URLSearchParams): Promise<Issued> {
    const hash = hashToken(need(form, "refresh_token"));
    const clientId = need(form, "client_id");
    if (!isOurResource(need(form, "resource"))) throw new OAuthRequestError("invalid_target", "resource must be the address of this MCP server.");

    const row = await rootPrisma.oAuthToken.findUnique({ where: { hash }, include: { grant: true } });
    if (!row || row.kind !== "REFRESH" || row.grant.clientId !== clientId) throw badGrant("This refresh token is not valid.");
    // A refresh can only keep or drop permissions. More needs the person's consent again.
    const asked = form.get("scope")?.split(" ").filter(Boolean);
    if (asked?.some(s => !row.scopes.includes(s))) throw new OAuthRequestError("invalid_scope", "A refresh can't add permissions. Ask the person again.");
    const access = await liveGrant(row.grant);

    const outcome = await rootPrisma.$transaction(async tx => {
        await lockGrant(tx, row.grantId);
        const now = new Date();
        const spent = await tx.oAuthToken.updateMany({ where: { hash, usedAt: null, revokedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
        if (!spent.count) {
            const current = await tx.oAuthToken.findUniqueOrThrow({ where: { hash } });
            if (!current.usedAt) return null;
            await tx.oAuthToken.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: now } });
            return "reused" as const;
        }
        const grant = await tx.oAuthGrant.findUnique({ where: { id: row.grantId }, select: { revokedAt: true } });
        if (!grant || grant.revokedAt || !access) return null;
        // The access token this one came with is replaced, not left to run out.
        await tx.oAuthToken.updateMany({ where: { familyId: row.familyId, kind: "ACCESS", revokedAt: null }, data: { revokedAt: now } });
        return issue(tx, row.grantId, asked?.length ? asked : row.scopes, row.familyId);
    });
    if (outcome === "reused") await suspicious(row.grant.organizationId, row.grant.userId, row.grantId, "refresh token");
    if (!outcome || outcome === "reused") throw badGrant("This refresh token is not valid. Connect again.");
    return outcome;
}

/** Form body with each parameter at most once (RFC 6749, section 3.2). */
async function readForm(req: Request): Promise<URLSearchParams> {
    if (!/^application\/x-www-form-urlencoded\b/i.test(req.headers.get("content-type") ?? "")) throw new OAuthRequestError("invalid_request", "Send the parameters as application/x-www-form-urlencoded.");
    if (Number(req.headers.get("content-length") ?? 0) > 16_384) throw new OAuthRequestError("invalid_request", "The request is too large.", 413);
    const text = await req.text();
    if (text.length > 16_384) throw new OAuthRequestError("invalid_request", "The request is too large.", 413);
    const form = new URLSearchParams(text);
    if (new Set(form.keys()).size !== [...form.keys()].length) throw new OAuthRequestError("invalid_request", "A parameter was sent twice.");
    if (req.headers.has("authorization") || form.has("client_secret")) throw new OAuthRequestError("invalid_client", "Clients of this server have no secret. Send client_id only.", 401);
    return form;
}

export async function tokenRequest(form: URLSearchParams): Promise<Issued> {
    switch (need(form, "grant_type")) {
        case "authorization_code": return exchangeCode(form);
        case "refresh_token": return refresh(form);
        default: throw new OAuthRequestError("unsupported_grant_type", "Use authorization_code or refresh_token.");
    }
}

/** RFC 7009. Either token ends the whole connection. Unknown tokens are not an error. */
export async function revokeRequest(form: URLSearchParams) {
    const token = need(form, "token"), clientId = need(form, "client_id");
    const row = await rootPrisma.oAuthToken.findUnique({ where: { hash: hashToken(token) }, include: { grant: true } });
    if (!row || row.grant.clientId !== clientId || row.grant.revokedAt) return;
    await revokeGrantTokens(row.grantId);
    await runWithTenant(row.grant.organizationId, () => audit(prisma, row.grant.userId, "oauth.revoked", "OAuthGrant", row.grantId, { clientId, by: "app" }));
}

/**
 * Runs a token or revocation request and answers in OAuth's own format. Only failures count towards
 * the limit: one assistant serves many people from the same address.
 */
export async function answerOAuth(req: Request, run: (form: URLSearchParams) => Promise<unknown>): Promise<Response> {
    const headers: Record<string, string> = { "Cache-Control": "no-store", Pragma: "no-cache" };
    try {
        return Response.json((await run(await readForm(req))) ?? {}, { headers });
    } catch (e) {
        if (!(e instanceof OAuthRequestError)) throw e;
        const wait = await hit(LIMITS.oauthFailedIp, clientIp(req.headers) ?? "unknown");
        if (wait) return Response.json({ error: "slow_down", error_description: "Too many failed requests." }, { status: 429, headers: { ...headers, "Retry-After": String(wait) } });
        return Response.json({ error: e.code, error_description: e.message }, { status: e.status, headers });
    }
}

export type Caller = Access & { grantId: string; clientId: string; clientName: string; tokenScopes: ScopeName[]; expiresAt: Date };

/** The person and app behind an access token, or null. Checked against the database on every call. */
export async function callerFor(token: string): Promise<Caller | null> {
    if (!/^dp_access_[\w-]{43}$/.test(token)) return null;
    const row = await rootPrisma.oAuthToken.findUnique({ where: { hash: hashToken(token) }, include: { grant: true } });
    if (!row || row.kind !== "ACCESS" || row.revokedAt || row.expiresAt <= new Date()) return null;
    const access = await liveGrant(row.grant);
    if (!access) return null;
    if (!row.grant.lastUsedAt || Date.now() - row.grant.lastUsedAt.getTime() > 60_000) {
        await rootPrisma.oAuthGrant.updateMany({ where: { id: row.grantId }, data: { lastUsedAt: new Date() } });
    }
    return { ...access, grantId: row.grantId, clientId: row.grant.clientId, clientName: row.grant.clientName, tokenScopes: row.scopes.filter(isScope), expiresAt: row.expiresAt };
}
