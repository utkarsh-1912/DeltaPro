import { Prisma, type Organization } from "@prisma/client";
import { prisma, rootPrisma } from "@/lib/prisma";
import { audit } from "@/lib/activity";
import { HttpError, assertFeature, type SessionUser } from "@/lib/api";
import { runAsSystem, runWithTenant } from "@/server/context";
import { connectorFeature, hasFeature } from "@/server/plans";
import { buildContext } from "./context";
import { decryptJson, signToken, verifyToken } from "./crypto";
import { appBaseUrl } from "./http";
import { PRIVATE_PROVIDER } from "./connectors/plugin";
import { builtInFor } from "./plugins/catalogue";
import { assertPluginActive, reconcileInstalls } from "./plugins/installs";
import { getConnector } from "./registry";
import { executeCommands } from "./commands";
import { retryDelivery } from "./dispatcher";
import { encryptCredentials, runPullSync, serializeIntegration, setupFor, setupOf, testIntegration, validateEvents, validateFields } from "./admin";

// Connections of installed plugins: settings, OAuth, test, activity and inbound webhooks. Installing and
// removing plugins is in services/plugins.
// Tenant scoping comes from the scoped client: an admin only ever sees their own organization's rows.

const OAUTH_REDIRECT = () => `${appBaseUrl()}/api/oauth/callback`;

async function load(id: string) {
    const i = await prisma.integration.findUnique({ where: { id } });
    if (!i) throw new HttpError(404, "Integration not found.");
    return i;
}

export type IntegrationInput = {
    provider: string; name: string; config: Record<string, any>; credentials: Record<string, any>; events?: string[];
};

/** Another connection for a built-in plugin that is already installed, such as a second webhook address. */
export async function createIntegration(actor: SessionUser, org: Organization, input: IntegrationInput) {
    const setup = setupOf(input.provider);
    const feature = connectorFeature(input.provider);
    if (feature) assertFeature(org, feature);
    await assertPluginActive(input);
    const { config, credentials } = validateFields(setup, input.config, input.credentials);
    const integration = await prisma.integration.create({
        data: {
            provider: input.provider,
            name: input.name,
            config,
            credentials: encryptCredentials(credentials),
            events: validateEvents(setup, input.events),
            createdById: actor.id,
        },
    });
    await audit(prisma, actor.id, "integration.created", "Integration", integration.id, { provider: integration.provider });
    return serializeIntegration(integration);
}

export const getIntegration = async (id: string) => serializeIntegration(await load(id));

export async function updateIntegration(actor: SessionUser, org: Organization, id: string, input: Partial<Omit<IntegrationInput, "provider">> & { enabled?: boolean }) {
    const current = await load(id);
    if (input.enabled) {
        const feature = connectorFeature(current.provider);
        if (feature) assertFeature(org, feature);
        await assertPluginActive(current);
    }
    const setup = await setupFor(current);
    const { config, credentials } = validateFields(
        setup,
        { ...(current.config as Record<string, any>), ...(input.config ?? {}) },
        input.credentials ?? {},
        decryptJson(current.credentials),
    );
    const updated = await prisma.integration.update({
        where: { id },
        data: {
            name: input.name,
            enabled: input.enabled,
            config,
            credentials: encryptCredentials(credentials),
            events: input.events && current.provider !== PRIVATE_PROVIDER ? validateEvents(setup, input.events) : undefined,
        },
    });
    await audit(prisma, actor.id, "integration.updated", "Integration", updated.id, { enabled: updated.enabled, events: updated.events });
    return serializeIntegration(updated);
}

/** Removes one of several connections. The last one goes with its plugin, so nothing is left half removed. */
export async function deleteIntegration(actor: SessionUser, id: string) {
    const current = await load(id);
    await prisma.$transaction(async tx => {
        const others = await tx.integration.findMany({ where: { provider: current.provider, id: { not: id } }, orderBy: { createdAt: "asc" }, take: 1 });
        const install = await tx.pluginInstall.findFirst({ where: { OR: [{ integrationId: id }, { key: builtInFor(current.provider)?.id ?? "" }] } });
        if (install && (!others.length || current.provider === PRIVATE_PROVIDER)) throw new HttpError(409, "This is the plugin's only connection. Remove the plugin instead.");
        if (install?.integrationId === id) await tx.pluginInstall.update({ where: { id: install.id }, data: { integrationId: others[0].id } });
        await tx.integration.delete({ where: { id } });
        await audit(tx, actor.id, "integration.deleted", "Integration", id, { provider: current.provider, name: current.name });
    });
}

export async function testIntegrationById(id: string, recipient?: string | null) {
    const i = await load(id);
    await assertPluginActive(i);
    try {
        return await testIntegration(i, recipient);
    } catch (e) {
        return { ok: false, retryable: false, error: e instanceof Error ? e.message : String(e) };
    }
}

export async function listDeliveries(id: string, status?: string | null) {
    await load(id);
    return rootPrisma.delivery.findMany({
        where: { integrationId: id, ...(status ? { status: { in: status.split(",") } } : {}) },
        include: { event: { select: { id: true, type: true, createdAt: true } } },
        orderBy: { createdAt: "desc" },
        take: 100,
    });
}

/** Replays a delivery after checking it belongs to one of the caller's integrations. */
export async function retryDeliveryForOrg(deliveryId: string) {
    const delivery = await rootPrisma.delivery.findUnique({ where: { id: deliveryId }, select: { integrationId: true } });
    if (!delivery) throw new HttpError(404, "Delivery not found.");
    const integration = await load(delivery.integrationId);
    if (!integration.enabled) throw new HttpError(409, "The plugin is stopped. Resume or review it, then retry.");
    return runAsSystem(() => retryDelivery(deliveryId));
}

export async function syncIntegrationById(id: string) {
    const i = await load(id);
    await assertPluginActive(i);
    return runPullSync(i);
}

// ---------- OAuth ----------

export async function startOAuth(id: string, nonce: string) {
    const i = await load(id);
    await assertPluginActive(i);
    const oauth = getConnector(i.provider)?.oauth;
    if (!oauth?.available()) throw new HttpError(400, "OAuth is not configured on the server for this provider. Set its client ID and secret.");
    const state = signToken({ integrationId: i.id, nonce }, 600);
    return oauth.authorizeUrl({ redirectUri: OAUTH_REDIRECT(), state, config: i.config as Record<string, any> });
}

/** Finishes a provider's sign-in. Returns the page to go back to, with the outcome in its query. */
export async function completeOAuth(actor: SessionUser, params: URLSearchParams, cookieNonce: string | undefined): Promise<string> {
    const failed = (message: string, page = "/integrations") => `${page}?oauth_error=${encodeURIComponent(message.slice(0, 300))}`;
    if (params.get("error")) return failed("The other service didn't allow the connection. Try Connect again.");
    const state = verifyToken<{ integrationId: string; nonce: string }>(params.get("state"));
    if (!state || !cookieNonce || state.nonce !== cookieNonce) return failed("The sign-in link expired. Try Connect again.");

    const integration = await prisma.integration.findUnique({ where: { id: state.integrationId } });
    const oauth = integration && getConnector(integration.provider)?.oauth;
    const code = params.get("code");
    if (!integration || !oauth || !code) return failed("That connection doesn't exist any more.");
    const page = `/integrations/${builtInFor(integration.provider)?.id ?? ""}`;
    try {
        await assertPluginActive(integration);
        const tokens = await oauth.exchange({ code, redirectUri: OAUTH_REDIRECT(), config: integration.config as Record<string, any> });
        await buildContext(integration).saveCredentials(tokens);
        await audit(prisma, actor.id, "integration.connected", "Integration", integration.id, { provider: integration.provider });
        return `${page}?connected=${integration.id}`;
    } catch (e) {
        return failed(e instanceof Error ? e.message : "Connecting failed. Try again.", page);
    }
}

// ---------- Inbound webhooks ----------

/**
 * Inbound call for one integration: verify → de-duplicate → map to commands → apply through
 * services, all inside the integration's organization.
 */
export async function handleInbound(integrationId: string, req: Request): Promise<unknown> {
    const find = () => rootPrisma.integration.findUnique({ where: { id: integrationId }, include: { organization: { select: { plan: true, status: true } } } });
    const owner = (await find())?.organizationId;
    if (owner) await reconcileInstalls(owner);
    const integration = owner ? await find() : null;
    const connector = integration && getConnector(integration.provider);
    const feature = integration && connectorFeature(integration.provider);
    if (!integration || integration.organization.status !== "ACTIVE" || (feature && !hasFeature(integration.organization.plan, feature))) throw new HttpError(404, "Not found");
    if (!integration.enabled || !connector?.receive) throw new HttpError(404, "Not found");

    return runWithTenant(integration.organizationId, async () => {
        const rawBody = await req.text();
        const inbound = { headers: req.headers, rawBody, url: new URL(req.url) };
        const ctx = buildContext(integration);
        if (connector.verify && !(await connector.verify(inbound, ctx))) throw new HttpError(401, "Signature check failed");

        const result = await connector.receive!(inbound, ctx);
        if (result.response) return result.response;

        if (result.deliveryId) {
            try {
                await rootPrisma.inboundEvent.create({ data: { id: `${integration.id}:${result.deliveryId}`.slice(0, 190), provider: integration.provider } });
            } catch (e) {
                if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: true, duplicate: true };
                throw e;
            }
        }
        const results = await executeCommands(result.commands, integration);
        const custom = result.onResult ? await result.onResult(results) : undefined;
        return custom ?? { ok: results.every(r => r.ok), results };
    });
}
