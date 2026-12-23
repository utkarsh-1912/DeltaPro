import { Prisma, Role, type Organization, type PluginInstall } from "@prisma/client";
import { ZodError } from "zod";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/activity";
import { HttpError, assertFeature, type SessionUser } from "@/lib/api";
import { log } from "@/lib/log";
import { connectorFeature, hasFeature, planFor } from "@/server/plans";
import { encryptCredentials, serializeIntegration, setupFromManifest, setupOf, validateEvents, validateFields } from "@/integrations/admin";
import { buildContext } from "@/integrations/context";
import { PRIVATE_PROVIDER } from "@/integrations/connectors/plugin";
import { CATALOGUE, builtIn } from "@/integrations/plugins/catalogue";
import { applyManifest, connectionsOf, reconcileInstalls } from "@/integrations/plugins/installs";
import { PERMISSIONS, asksFor, digestOf, newAsks, parseManifest, type PluginManifest } from "@/integrations/plugins/manifest";
import { getConnector } from "@/integrations/registry";

// Installing, updating, pausing and removing plugins. What a plugin may do is its manifest, pinned by
// digest to exactly what the admin was shown.

/** Private plugins live under their own prefix, so one can never pass for a built-in plugin. */
const PRIVATE_KEY = "private-";
const MAX_PRIVATE = 20;

const providerOf = (m: PluginManifest) => m.connector ?? PRIVATE_PROVIDER;
const manifestOf = (i: PluginInstall) => i.manifest as unknown as PluginManifest;
const adminOnly = (actor: SessionUser) => { if (actor.role !== Role.ADMIN) throw new HttpError(403, "Only an admin can manage plugins."); };

function lockFor(org: Organization, m: PluginManifest) {
    const feature = connectorFeature(providerOf(m));
    return feature && !hasFeature(org.plan, feature) ? planFor(feature).name : null;
}
function assertPlan(org: Organization, m: PluginManifest) {
    const feature = connectorFeature(providerOf(m));
    if (feature) assertFeature(org, feature);
}

const card = (org: Organization, key: string, m: PluginManifest, install: PluginInstall | undefined, extra: { failing: number; unlinked: boolean }) => ({
    key, name: m.name, summary: m.summary, category: m.category, publisher: m.publisher, version: m.version,
    private: !m.connector, status: install?.status ?? null, requiredPlan: lockFor(org, m), ...extra,
});

export async function listPlugins(actor: SessionUser, org: Organization) {
    adminOnly(actor);
    await reconcileInstalls(org.id);
    const [installs, connections, failed] = await Promise.all([
        prisma.pluginInstall.findMany({ orderBy: { createdAt: "asc" } }),
        prisma.integration.findMany({ select: { id: true, provider: true } }),
        prisma.delivery.groupBy({ by: ["integrationId"], where: { integration: { organizationId: org.id }, status: { in: ["FAILED", "DEAD"] }, updatedAt: { gte: new Date(Date.now() - 7 * 24 * 3600 * 1000) } }, _count: true }),
    ]);
    const failing = (provider: string, id?: string | null) => connections.filter(c => (provider === PRIVATE_PROVIDER ? c.id === id : c.provider === provider))
        .reduce((n, c) => n + (failed.find(f => f.integrationId === c.id)?._count ?? 0), 0);
    const byKey = new Map(installs.map(i => [i.key, i]));
    return {
        plugins: [
            ...CATALOGUE.map(m => card(org, m.id, m, byKey.get(m.id), { failing: failing(m.connector!), unlinked: !byKey.has(m.id) && connections.some(c => c.provider === m.connector) })),
            ...installs.filter(i => !builtIn(i.key)).map(i => card(org, i.key, manifestOf(i), i, { failing: failing(PRIVATE_PROVIDER, i.integrationId), unlinked: false })),
        ],
    };
}

/** The parts of a manifest an admin reads before agreeing. `asks` lines marked new weren't agreed to yet. */
function describeManifest(m: PluginManifest, agreed: string[] | null) {
    const fresh = new Set(agreed ? newAsks(m, agreed) : []);
    return {
        name: m.name, summary: m.summary, description: m.description, publisher: m.publisher, category: m.category, version: m.version, digest: digestOf(m),
        private: !m.connector, provider: providerOf(m),
        permissions: m.permissions.map(p => ({ permission: p.permission, label: PERMISSIONS[p.permission], reason: p.reason, isNew: fresh.has(`permission:${p.permission}`) })),
        hosts: m.hosts.map(h => ({ host: h, isNew: fresh.has(`host:${h}`) })),
        hostNote: m.hostNote ?? null,
        dataSent: m.dataSent,
        events: m.events.map(e => ({ type: e.type, fields: e.fields, isNew: e.fields.some(f => fresh.has(`field:${e.type}:${f}`)) })),
        actions: m.actions.map(a => ({ event: a.event, method: a.method, url: a.url })),
        settings: m.settings,
    };
}

async function find(key: string) {
    const install = await prisma.pluginInstall.findFirst({ where: { key } });
    const manifest = builtIn(key) ?? (install ? manifestOf(install) : null);
    if (!manifest) throw new HttpError(404, "That plugin doesn't exist, or was removed.");
    return { install, manifest };
}

export async function getPlugin(actor: SessionUser, org: Organization, key: string) {
    adminOnly(actor);
    await reconcileInstalls(org.id);
    const { install, manifest } = await find(key);
    const connector = getConnector(providerOf(manifest));
    const connections = manifest.connector || install ? await prisma.integration.findMany({ where: connectionsOf(install ?? { key, integrationId: null }), orderBy: { createdAt: "asc" } }) : [];
    const installer = install ? await prisma.user.findUnique({ where: { id: install.installedById }, select: { name: true, email: true } }) : null;
    return {
        key,
        ...describeManifest(manifest, install?.scopes ?? null),
        requiredPlan: lockFor(org, manifest),
        defaultEvents: manifest.connector ? connector?.defaultEvents ?? [] : manifest.events.map(e => e.type),
        abilities: { signIn: !!connector?.oauth?.available(), sync: !!connector?.pullSync, sends: !!connector?.handle, several: !!manifest.connector },
        install: install && { status: install.status, version: install.version, digest: install.digest, agreedBy: installer?.name ?? installer?.email ?? null, createdAt: install.createdAt, updatedAt: install.updatedAt },
        connections: await Promise.all(connections.map(serializeIntegration)),
    };
}

type ConnectionInput = { name?: string; config: Record<string, any>; credentials: Record<string, any>; events?: string[] };

/** The digest the admin saw must be the one installed, so nothing can change between reading and agreeing. */
function assertSeen(manifest: PluginManifest, digest: string) {
    if (digestOf(manifest) !== digest) throw new HttpError(409, "This plugin changed while you were reading. Reload and check it again.");
}

async function createInstall(actor: SessionUser, key: string, m: PluginManifest, connection: ConnectionInput) {
    const setup = m.connector ? setupOf(m.connector) : setupFromManifest(m);
    const provider = providerOf(m);
    return prisma.$transaction(async tx => {
        if (await tx.pluginInstall.findFirst({ where: { key }, select: { id: true } })) throw new HttpError(409, `${m.name} is already installed.`);
        // Connections made before the plugin was agreed to are taken over with their settings.
        const existing = m.connector ? await tx.integration.findFirst({ where: { provider }, orderBy: { createdAt: "asc" } }) : null;
        if (existing) await tx.integration.updateMany({ where: { provider }, data: { enabled: true } });
        const integration = existing ?? await (async () => {
            const { config, credentials } = validateFields(setup, connection.config, connection.credentials);
            return tx.integration.create({
                data: { provider, name: connection.name || m.name, config, credentials: encryptCredentials(credentials), events: m.connector ? validateEvents(setup, connection.events) : setup.defaultEvents, createdById: actor.id },
            });
        })();
        const install = await tx.pluginInstall.create({
            data: { key, version: m.version, manifest: m as unknown as Prisma.InputJsonValue, digest: digestOf(m), scopes: asksFor(m), integrationId: integration.id, installedById: actor.id },
        });
        await audit(tx, actor.id, "plugin.installed", "PluginInstall", install.id, { key, version: m.version, digest: install.digest, scopes: install.scopes });
        return install;
    }).catch(e => {
        // Two admins pressed Install at once.
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new HttpError(409, `${m.name} is already installed.`);
        throw e;
    });
}

export async function installPlugin(actor: SessionUser, org: Organization, key: string, input: { digest: string } & ConnectionInput) {
    adminOnly(actor);
    const manifest = builtIn(key);
    if (!manifest) throw new HttpError(404, "That plugin doesn't exist.");
    assertPlan(org, manifest);
    assertSeen(manifest, input.digest);
    await createInstall(actor, key, manifest, input);
    return getPlugin(actor, org, key);
}

function readPrivate(input: unknown): { key: string; manifest: PluginManifest } {
    if (JSON.stringify(input ?? null).length > 60_000) throw new HttpError(400, "The manifest is too large.");
    let manifest: PluginManifest;
    try { manifest = parseManifest(input, "private"); } catch (e) {
        if (!(e instanceof ZodError)) throw e;
        throw new HttpError(400, `The manifest has a problem: ${e.issues.slice(0, 3).map(i => `${i.path.join(".") || "manifest"} ${i.message}`).join("; ")}.`);
    }
    if (builtIn(manifest.id) || manifest.id.startsWith(PRIVATE_KEY)) throw new HttpError(400, "Choose another id. This one is taken.");
    return { key: `${PRIVATE_KEY}${manifest.id}`, manifest };
}

/** Reads a pasted manifest and shows what it would do. Saves nothing. */
export async function checkPrivatePlugin(actor: SessionUser, org: Organization, input: unknown) {
    adminOnly(actor);
    const { key, manifest } = readPrivate(input);
    assertPlan(org, manifest);
    const install = await prisma.pluginInstall.findFirst({ where: { key } });
    return { key, ...describeManifest(manifest, install?.scopes ?? null), installedVersion: install?.version ?? null };
}

const newer = (a: string, b: string) => {
    const [x, y] = [a, b].map(v => v.split(".").map(Number));
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
    return false;
};

/** Installs a pasted manifest, or updates the one with the same id. */
export async function savePrivatePlugin(actor: SessionUser, org: Organization, input: { manifest: unknown; digest: string } & ConnectionInput) {
    adminOnly(actor);
    const { key, manifest } = readPrivate(input.manifest);
    assertPlan(org, manifest);
    assertSeen(manifest, input.digest);
    const install = await prisma.pluginInstall.findFirst({ where: { key } });
    if (!install) {
        if ((await prisma.pluginInstall.count({ where: { key: { startsWith: PRIVATE_KEY } } })) >= MAX_PRIVATE) throw new HttpError(409, `You can have ${MAX_PRIVATE} private plugins. Remove one first.`);
        await createInstall(actor, key, manifest, input);
    } else {
        if (!newer(manifest.version, install.version)) throw new HttpError(409, `Version ${install.version} is installed. Raise the version to update it.`);
        await prisma.$transaction(tx => applyManifest(tx, install, manifest, actor.id));
    }
    return getPlugin(actor, org, key);
}

export async function changePlugin(actor: SessionUser, org: Organization, key: string, input: { action: "pause" | "resume" } | { action: "agree"; digest: string }) {
    adminOnly(actor);
    await reconcileInstalls(org.id);
    const { install, manifest } = await find(key);
    if (!install) throw new HttpError(404, `${manifest.name} isn't installed.`);
    if (input.action !== "pause") assertPlan(org, manifest);
    if (input.action === "agree") assertSeen(manifest, input.digest);

    const from = input.action === "pause" ? "ACTIVE" : input.action === "resume" ? "PAUSED" : "NEEDS_REVIEW";
    const to = input.action === "pause" ? "PAUSED" : "ACTIVE";
    await prisma.$transaction(async tx => {
        const changed = await tx.pluginInstall.updateMany({
            where: { id: install.id, status: from, digest: install.digest },
            data: { status: to, ...(input.action === "agree" ? { scopes: asksFor(manifest), installedById: actor.id } : {}) },
        });
        if (!changed.count) throw new HttpError(409, "This plugin was changed by someone else. Reload and try again.");
        await tx.integration.updateMany({ where: connectionsOf(install), data: { enabled: to === "ACTIVE", ...(input.action === "agree" && !manifest.connector ? { events: manifest.events.map(e => e.type) } : {}) } });
        await audit(tx, actor.id, `plugin.${input.action === "pause" ? "paused" : input.action === "resume" ? "resumed" : "agreed"}`, "PluginInstall", install.id, { key, version: manifest.version, ...(input.action === "agree" ? { scopes: asksFor(manifest) } : {}) });
    });
    return getPlugin(actor, org, key);
}

/** Disconnects, deletes settings and secrets, and stops everything waiting. Says what could not be undone from here. */
export async function removePlugin(actor: SessionUser, key: string) {
    adminOnly(actor);
    const { install, manifest } = await find(key);
    if (!install) throw new HttpError(404, `${manifest.name} isn't installed.`);
    const connector = getConnector(providerOf(manifest));
    const connections = await prisma.integration.findMany({ where: connectionsOf(install) });

    // Off first, so nothing new starts while the rest happens.
    await prisma.integration.updateMany({ where: connectionsOf(install), data: { enabled: false } });
    let ended = 0;
    if (connector?.disconnect) {
        for (const c of connections) {
            const ok = await connector.disconnect(buildContext(c)).catch(e => { log.error("plugin.disconnect_failed", e, { key }); return false; });
            if (ok) ended++;
        }
    }
    const stopped = await prisma.$transaction(async tx => {
        const waiting = await tx.delivery.count({ where: { integrationId: { in: connections.map(c => c.id) }, status: { in: ["PENDING", "FAILED", "RUNNING"] } } });
        const gone = await tx.pluginInstall.deleteMany({ where: { id: install.id } });
        if (!gone.count) throw new HttpError(409, "Someone else just removed this plugin.");
        await tx.integration.deleteMany({ where: connectionsOf(install) });
        await audit(tx, actor.id, "plugin.removed", "PluginInstall", install.id, { key, version: install.version, connections: connections.length, stopped: waiting });
        return waiting;
    });

    const notes = ["Its settings, secrets and activity log were deleted."];
    if (stopped) notes.push(`${stopped} ${stopped === 1 ? "message" : "messages"} still waiting to be sent ${stopped === 1 ? "was" : "were"} stopped.`);
    if (connections.length && ended === connections.length) notes.push(`DeltaPro's access at ${manifest.name} was ended too.`);
    else if (manifest.connector) notes.push(`Also remove DeltaPro, or the key or webhook you made for it, on the ${manifest.name} side.`);
    notes.push("What it already sent stays where it was sent.");
    return { removed: manifest.name, notes };
}
