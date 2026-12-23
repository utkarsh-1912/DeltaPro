import { Role, type Organization } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit, notify } from "@/lib/activity";
import { HttpError } from "@/lib/errors";
import type { SessionUser } from "@/lib/api";
import { hasFeature, planFor } from "@/server/plans";
import { assistantFeature } from "./access";
import { assertClientId, clientNames, loadClient } from "./clients";
import { mcpResource } from "./origin";
import { SCOPE_NAMES, describeScopes } from "./scopes";
import { revokeGrantTokens } from "./tokens";

/** Connections that still work: not revoked, and with a token that hasn't run out. */
const active = () => ({ revokedAt: null, tokens: { some: { revokedAt: null, usedAt: null, expiresAt: { gt: new Date() } } } });

const hostOf = (clientId: string) => { try { return new URL(clientId).hostname; } catch { return clientId; } };

export async function listConnections(actor: SessionUser, org: Organization) {
    const feature = assistantFeature();
    const included = !feature || hasFeature(org.plan, feature);
    const isAdmin = actor.role === Role.ADMIN;
    const grants = await prisma.oAuthGrant.findMany({
        where: { ...active(), ...(isAdmin ? {} : { userId: actor.id }) },
        include: { user: { select: { name: true, email: true } } },
        orderBy: { createdAt: "desc" },
        take: 500,
    });
    const connections = grants.map(g => ({
        id: g.id, mine: g.userId === actor.id, person: g.user.name ?? g.user.email, appName: g.clientName, appHost: hostOf(g.clientId), clientId: g.clientId,
        scopes: describeScopes(g.scopes), createdAt: g.createdAt, lastUsedAt: g.lastUsedAt,
    }));
    return { address: mcpResource(), included, requiredPlan: feature && !included ? planFor(feature).name : null, connections, admin: isAdmin ? await clientsForAdmin() : null };
}

/** Every app with a decision, and every app someone asked for that has none. */
async function clientsForAdmin() {
    const [rules, asked] = await Promise.all([
        prisma.apiClientRule.findMany({ orderBy: { updatedAt: "desc" } }),
        prisma.auditLog.findMany({ where: { action: "oauth.client_requested", createdAt: { gte: new Date(Date.now() - 90 * 24 * 3600 * 1000) } }, include: { actor: { select: { name: true, email: true } } }, orderBy: { createdAt: "desc" }, take: 200 }),
    ]);
    const decided = new Set(rules.map(r => r.clientId));
    const waiting = new Map<string, string[]>();
    for (const a of asked) {
        if (decided.has(a.entityId)) continue;
        const who = a.actor?.name ?? a.actor?.email ?? "Someone";
        const people = waiting.get(a.entityId) ?? [];
        if (!people.includes(who)) people.push(who);
        waiting.set(a.entityId, people);
    }
    const names = await clientNames([...decided, ...waiting.keys()]);
    const base = (id: string) => ({ clientId: id, name: names.get(id) ?? hostOf(id), host: hostOf(id) });
    return {
        waiting: [...waiting].map(([id, people]) => ({ ...base(id), askedBy: people })),
        clients: rules.map(r => ({ ...base(r.clientId), allowed: r.allowed, maxScopes: r.maxScopes, updatedAt: r.updatedAt })),
        scopes: describeScopes(SCOPE_NAMES),
    };
}

/** The person themselves, or an admin. */
export async function revokeConnection(actor: SessionUser, id: string) {
    const grant = await prisma.oAuthGrant.findUnique({ where: { id } });
    if (!grant || (grant.userId !== actor.id && actor.role !== Role.ADMIN)) throw new HttpError(404, "That connection doesn't exist any more.");
    if (!grant.revokedAt) {
        await revokeGrantTokens(id);
        await audit(prisma, actor.id, "oauth.revoked", "OAuthGrant", id, { clientId: grant.clientId, person: grant.userId });
        if (grant.userId !== actor.id) await notify(prisma, grant.userId, "App disconnected", `An admin disconnected ${grant.clientName} from your account.`, "alert");
    }
    return { ok: true };
}

/** Allow an app up to some permissions, or block it. Blocking ends every connection it has here. */
export async function setClientRule(actor: SessionUser, org: Organization, input: { clientId: string; allowed: boolean; maxScopes: string[] }) {
    if (actor.role !== Role.ADMIN) throw new HttpError(403, "Only an admin can decide about apps.");
    assertClientId(input.clientId);
    const maxScopes = input.allowed ? SCOPE_NAMES.filter(s => input.maxScopes.includes(s)) : [];
    if (input.allowed) {
        const feature = assistantFeature();
        if (feature && !hasFeature(org.plan, feature)) throw new HttpError(402, `Connecting assistants needs the ${planFor(feature).name} plan. An admin can upgrade in Settings → Organization.`, { feature, plan: planFor(feature).id });
        if (!maxScopes.length) throw new HttpError(400, "Choose at least one permission, or block the app.");
        await loadClient(input.clientId);
    }
    const data = { allowed: input.allowed, maxScopes, decidedById: actor.id };
    await prisma.$transaction(async tx => {
        const where = { organizationId_clientId: { organizationId: org.id, clientId: input.clientId } };
        await tx.apiClientRule.upsert({ where, create: { clientId: input.clientId, ...data }, update: data });
        await audit(tx, actor.id, input.allowed ? "oauth.client_allowed" : "oauth.client_blocked", "ApiClientRule", input.clientId, { maxScopes });
    });
    let ended = 0;
    if (!input.allowed) {
        for (const g of await prisma.oAuthGrant.findMany({ where: { clientId: input.clientId, revokedAt: null }, select: { id: true } })) {
            await revokeGrantTokens(g.id);
            ended++;
        }
    }
    return { ok: true, ended };
}
