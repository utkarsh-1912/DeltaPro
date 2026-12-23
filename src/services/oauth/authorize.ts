import { randomBytes } from "node:crypto";
import { Role, type Organization } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit, notify } from "@/lib/activity";
import { HttpError } from "@/lib/errors";
import type { SessionUser } from "@/lib/api";
import { LIMITS, enforce } from "@/server/rate-limit";
import { hasFeature, planFor } from "@/server/plans";
import { safeEqual, signToken, verifyToken } from "@/integrations/crypto";
import { accessFor, assistantFeature } from "./access";
import { isLoopback, loadClient, redirectMatches, type OAuthClientInfo } from "./clients";
import { isOurResource, issuer, mcpResource } from "./origin";
import { BASIC_SCOPES, describeScopes, parseScopes } from "./scopes";
import { CODE_SECONDS, hashToken, newSecret } from "./tokens";

// Consent for an outside assistant. The page asks describeRequest() what to show, and posts the
// signed answer back to decide(). https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization

const CONSENT_SECONDS = 10 * 60;

type Consent = {
    purpose: "oauth-consent";
    /** Who was shown the page, and in which browser. */
    userId: string; organizationId: string; browser: string;
    clientId: string; redirectUri: string; challenge: string; scopes: string[]; state: string | null;
};

/** Adds the answer to the client's address, keeping any query it had. */
function backTo(redirectUri: string, params: Record<string, string>, state: string | null): string {
    const url = new URL(redirectUri);
    for (const [k, v] of Object.entries({ ...params, ...(state ? { state } : {}), iss: issuer() })) url.searchParams.set(k, v);
    return url.href;
}

const one = (q: URLSearchParams, name: string) => {
    if (q.getAll(name).length > 1) throw new HttpError(400, `The app's link has "${name}" twice. Start again from the app.`);
    return q.get(name);
};

/**
 * Checks a request to connect and says what to show. Problems are shown here and never sent on by
 * themselves, so this address can't be used to bounce people to another site.
 */
export async function describeRequest(actor: SessionUser, org: Organization, q: URLSearchParams, browser: string) {
    await enforce([LIMITS.connectApp, actor.id]);
    const clientId = one(q, "client_id"), redirectUri = one(q, "redirect_uri");
    if (!clientId || !redirectUri) throw new HttpError(400, "This link is incomplete. Start again from the app you want to connect.");
    const client: OAuthClientInfo = await loadClient(clientId);
    if (!redirectMatches(client.redirectUris, redirectUri)) throw new HttpError(400, "This link would send you to an address the app didn't register. Nothing was connected.");

    const state = one(q, "state");
    if (state && state.length > 2000) throw new HttpError(400, "This link is too long. Start again from the app.");
    const app = { name: client.name, host: client.host, clientId, returnsTo: new URL(redirectUri).host, onThisComputer: isLoopback(redirectUri) };
    const problem = (error: string, message: string) => ({ status: "invalid" as const, app, message, returnUrl: backTo(redirectUri, { error, error_description: message }, state) });

    if (one(q, "response_type") !== "code") return problem("unsupported_response_type", "The app asked for a kind of sign-in DeltaPro doesn't offer.");
    const challenge = one(q, "code_challenge");
    if (one(q, "code_challenge_method") !== "S256" || !challenge || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return problem("invalid_request", "The app didn't use the required protection (PKCE with S256).");
    if (!isOurResource(one(q, "resource"))) return problem("invalid_target", "The app asked for access to a different service.");
    const scopeText = one(q, "scope");
    const asked = scopeText ? parseScopes(scopeText) : BASIC_SCOPES;
    if (!asked.length) return problem("invalid_scope", "The app asked for permissions DeltaPro doesn't have.");

    const feature = assistantFeature();
    if (feature && !hasFeature(org.plan, feature)) return problem("access_denied", `Connecting assistants needs the ${planFor(feature).name} plan. Ask an admin.`);
    const access = await accessFor(actor.id, org.id, clientId);
    if (!access) throw new HttpError(403, "Your account can't connect apps.");
    if (!access.clientAllowed) return { status: "blocked" as const, app, isAdmin: access.actor.role === Role.ADMIN, returnUrl: backTo(redirectUri, { error: "access_denied" }, state) };

    const scopes = asked.filter(s => access.permitted.includes(s));
    if (!scopes.length) return problem("access_denied", "Your role, or your organization's rules for this app, don't allow what it asked for.");
    const consent: Consent = { purpose: "oauth-consent", userId: actor.id, organizationId: org.id, browser: hashToken(browser), clientId, redirectUri, challenge, scopes, state };
    return {
        status: "ask" as const,
        app,
        organization: org.name,
        person: { name: actor.name ?? null, email: actor.email ?? null },
        scopes: describeScopes(scopes),
        refused: describeScopes(asked.filter(s => !scopes.includes(s))).map(s => s.label),
        request: signToken(consent, CONSENT_SECONDS),
    };
}

export async function decide(actor: SessionUser, browser: string | undefined, input: { request: string; approve: boolean; scopes: string[] }): Promise<{ redirectTo: string }> {
    await enforce([LIMITS.connectApp, actor.id]);
    const c = verifyToken<Consent>(input.request);
    if (!c || c.purpose !== "oauth-consent" || c.userId !== actor.id || c.organizationId !== actor.organizationId || !browser || !safeEqual(c.browser, hashToken(browser))) {
        throw new HttpError(403, "This page expired. Start again from the app you want to connect.");
    }
    if (!input.approve) return { redirectTo: backTo(c.redirectUri, { error: "access_denied" }, c.state) };

    const scopes = [...new Set(input.scopes)];
    if (!scopes.length) throw new HttpError(400, "Choose at least one permission, or cancel.");
    const access = await accessFor(actor.id, actor.organizationId, c.clientId);
    if (!access?.clientAllowed) throw new HttpError(403, "This app is not allowed in your organization. Ask an admin.");
    if (scopes.some(s => !c.scopes.includes(s) || !(access.permitted as string[]).includes(s))) throw new HttpError(403, "You can't give one of these permissions. Reload the page.");
    const client = await loadClient(c.clientId);
    if (!redirectMatches(client.redirectUris, c.redirectUri)) throw new HttpError(400, "The app changed its address. Start again.");

    const code = newSecret("code");
    await prisma.$transaction(async tx => {
        const grant = await tx.oAuthGrant.create({ data: { userId: actor.id, clientId: client.id, clientName: client.name, scopes, resource: mcpResource() } });
        await tx.oAuthCode.create({ data: { hash: hashToken(code), grantId: grant.id, redirectUri: c.redirectUri, challenge: c.challenge, scopes, expiresAt: new Date(Date.now() + CODE_SECONDS * 1000) } });
        await audit(tx, actor.id, "oauth.granted", "OAuthGrant", grant.id, { clientId: client.id, clientName: client.name, scopes });
    });
    return { redirectTo: backTo(c.redirectUri, { code }, c.state) };
}

export const newBrowserSecret = () => randomBytes(24).toString("base64url");

/** Someone tried an app nobody has decided about. Tells the admins once a day per app and person. */
export async function askForClient(actor: SessionUser, clientId: string) {
    await enforce([LIMITS.clientRequest, actor.id]);
    const client = await loadClient(clientId);
    const recent = await prisma.auditLog.findFirst({ where: { action: "oauth.client_requested", entityId: clientId, actorId: actor.id, createdAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) } } });
    if (recent) return { ok: true };
    const admins = await prisma.user.findMany({ where: { role: Role.ADMIN, isActive: true }, select: { id: true }, take: 20 });
    await prisma.$transaction(async tx => {
        await audit(tx, actor.id, "oauth.client_requested", "ApiClientRule", clientId, { clientName: client.name });
        for (const a of admins) await notify(tx, a.id, "App waiting for a decision", `${actor.name ?? actor.email} wants to connect ${client.name} (${client.host}). Allow or block it in Connected apps.`, "alert");
    });
    return { ok: true };
}
