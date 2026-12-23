import { Role, type PluginInstall, type Prisma } from "@prisma/client";
import { prisma, rootPrisma } from "@/lib/prisma";
import { audit, notify, type Db } from "@/lib/activity";
import { assertFeature } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { requireOrgId, runWithTenant } from "@/server/context";
import { connectorFeature } from "@/server/plans";
import { getOrganization } from "@/services/organizations";
import { PRIVATE_PROVIDER } from "../connectors/plugin";
import { CATALOGUE, DIGESTS, builtIn, builtInFor } from "./catalogue";
import { digestOf, newAsks, type PluginManifest } from "./manifest";

/** The connections a plugin runs: every one of its connector, or the single one of a private plugin. */
export const connectionsOf = (install: Pick<PluginInstall, "key" | "integrationId">): Prisma.IntegrationWhereInput => {
    const connector = builtIn(install.key)?.connector;
    return connector ? { provider: connector } : { id: install.integrationId ?? "" };
};

/**
 * Puts a new manifest in place of the pinned one. When it asks for nothing new it simply applies.
 * Otherwise the plugin and everything it runs stops until an admin agrees.
 */
export async function applyManifest(db: Db, install: PluginInstall, manifest: PluginManifest, actorId: string | null) {
    const asks = newAsks(manifest, install.scopes);
    const needsReview = asks.length > 0 || install.status === "NEEDS_REVIEW";
    const changed = await db.pluginInstall.updateMany({
        where: { id: install.id, digest: install.digest },
        data: { version: manifest.version, manifest: manifest as unknown as Prisma.InputJsonValue, digest: digestOf(manifest), status: needsReview ? "NEEDS_REVIEW" : install.status },
    });
    if (!changed.count) return;
    if (needsReview) await db.integration.updateMany({ where: connectionsOf(install), data: { enabled: false } });
    else if (!builtIn(install.key)) await db.integration.updateMany({ where: connectionsOf(install), data: { events: manifest.events.map(e => e.type) } });
    await audit(db, actorId, "plugin.updated", "PluginInstall", install.id, { key: install.key, from: install.version, to: manifest.version, needsReview, asks });
    if (needsReview && install.status !== "NEEDS_REVIEW") {
        const admins = await db.user.findMany({ where: { role: Role.ADMIN, isActive: true }, select: { id: true }, take: 20 });
        for (const a of admins) await notify(db, a.id, `${manifest.name} stopped`, `Version ${manifest.version} asks for more than you agreed to. Review it in Integrations.`, "alert");
    }
}

/**
 * Built-in plugins change when DeltaPro is updated. Runs before anything a plugin does, so new code
 * never works under an old agreement.
 */
export async function reconcileInstalls(organizationId?: string) {
    const stale = await rootPrisma.pluginInstall.findMany({ where: { organizationId, OR: CATALOGUE.map(m => ({ key: m.id, digest: { not: DIGESTS.get(m.id)! } })) }, take: 500 });
    for (const install of stale) {
        await runWithTenant(install.organizationId, () => prisma.$transaction(tx => applyManifest(tx, install, builtIn(install.key)!, null)));
    }
}

/** Stops a connection from being made, switched on or used by hand without the plan and an agreement behind it. */
export async function assertPluginActive(integration: { id?: string; provider: string }) {
    const feature = connectorFeature(integration.provider), org = await getOrganization(requireOrgId());
    if (feature && org) assertFeature(org, feature);
    const install = integration.provider === PRIVATE_PROVIDER
        ? await prisma.pluginInstall.findFirst({ where: { integrationId: integration.id ?? "" } })
        : await prisma.pluginInstall.findFirst({ where: { key: builtInFor(integration.provider)?.id ?? "" } });
    if (!install) throw new HttpError(409, "Add this plugin first, and agree to what it can see.");
    if (install.status === "PAUSED") throw new HttpError(409, "This plugin is paused. Resume it first.");
    if (install.status === "NEEDS_REVIEW") throw new HttpError(409, "This plugin's update asks for more. Review it first.");
}
