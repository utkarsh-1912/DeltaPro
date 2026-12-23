import type { PluginInstall } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { currentOrgId } from "@/server/context";
import type { DomainEvent } from "../events";
import { failure, http, networkFailure, skipped } from "../http";
import { EVENT_FIELDS, digestOf, parseManifest, type PluginManifest } from "../plugins/manifest";
import { TemplateError, renderHeader, renderJson, renderUrl, type Values } from "../plugins/template";
import { checkUrl } from "../safe-fetch";
import type { Connector, DeliveryResult } from "../types";

export const PRIVATE_PROVIDER = "plugin";

/** The request a manifest describes for an event. Throws when it can't be made safely. */
export function buildRequest(manifest: PluginManifest, event: DomainEvent, settings: Record<string, unknown>, secrets: Record<string, unknown>) {
    const action = manifest.actions.find(a => a.event === event.type);
    if (!action) return null;
    const allowed = manifest.events.find(e => e.type === event.type)!.fields;
    const values: Values = { event: { id: event.id, type: event.type, occurredAt: event.occurredAt }, data: pick(event.data, allowed), settings, secrets };
    const url = renderUrl(action.url, values);
    // The manifest was checked when it was installed. This is the check that counts: right before the call.
    if (!manifest.hosts.includes(checkUrl(url).hostname)) throw new TemplateError("The address isn't on one of the plugin's hosts.");
    return {
        url,
        init: {
            method: action.method,
            headers: {
                ...Object.fromEntries(Object.entries(action.headers).map(([k, v]) => [k, renderHeader(v, values)])),
                "Content-Type": "application/json", "User-Agent": "DeltaPro-Plugins/1.0", "Idempotency-Key": event.id,
            },
            body: JSON.stringify(renderJson(action.body, values)),
        },
    };
}

/** Only the fields the admin agreed to exist for the template. */
function pick(data: unknown, fields: string[]) {
    const out: Record<string, any> = {};
    for (const f of fields) {
        const parts = f.split(".");
        let from: any = data, to = out;
        for (const p of parts.slice(0, -1)) {
            from = from?.[p];
            to = to[p] ??= {};
        }
        to[parts[parts.length - 1]] = from?.[parts[parts.length - 1]] ?? null;
    }
    return out;
}

async function load(integrationId: string): Promise<{ install: PluginInstall; manifest: PluginManifest } | string> {
    if (!currentOrgId()) return "The plugin ran outside its organization.";
    const install = await prisma.pluginInstall.findFirst({ where: { integrationId } });
    if (!install) return "The plugin was removed.";
    if (install.status !== "ACTIVE") return install.status === "PAUSED" ? "The plugin is paused." : "The plugin waits for an admin to agree to its update.";
    const manifest = parseManifest(install.manifest, "private");
    return digestOf(manifest) === install.digest ? { install, manifest } : "The plugin's manifest changed after it was agreed to. Add it again.";
}

/** Made-up values for the Test button, clearly marked. */
function sample(type: string): Record<string, unknown> {
    const data: Record<string, any> = {};
    for (const f of EVENT_FIELDS[type as keyof typeof EVENT_FIELDS] ?? []) {
        const [a, b, c] = f.split(".");
        const value = /Date$|\.date$/.test(f) ? "2027-03-15" : /Time$/.test(f) ? "2027-03-15T09:00:00.000Z" : /^request\.is|isWfh/.test(f) ? false : f.endsWith("duration") ? 1 : f.endsWith("email") ? "test@example.com" : "DeltaPro test";
        if (!b) data[a] = value;
        else if (!c) (data[a] ??= {})[b] = value;
        else ((data[a] ??= {})[b] ??= {})[c] = value;
    }
    return data;
}

/** Runs the plugins an admin added as a manifest. They are data: an event goes in, one HTTP request comes out. */
export const pluginConnector: Connector = {
    provider: PRIVATE_PROVIDER,
    name: "Private plugin",
    fields: [],
    supportedEvents: "*",
    defaultEvents: [],
    async handle(event, ctx): Promise<DeliveryResult> {
        const loaded = await load(ctx.integration.id);
        if (typeof loaded === "string") return { ok: false, retryable: false, error: loaded };
        const { manifest } = loaded;
        const subject = event.type === "integration.test" ? { ...event, type: manifest.events[0].type as DomainEvent["type"], data: sample(manifest.events[0].type) } : event;
        try {
            const request = buildRequest(manifest, subject, ctx.integration.config, ctx.credentials);
            if (!request) return skipped("The plugin does nothing for this event.");
            const res = await http(request.url, request.init);
            if (!res.ok) return failure(res, manifest.name);
            await res.body?.cancel().catch(() => {});
            return { ok: true, note: event.type === "integration.test" ? `Sent a made-up ${subject.type} event.` : undefined };
        } catch (e) {
            if (e instanceof TemplateError) return { ok: false, retryable: false, error: `${manifest.name}: ${e.message}` };
            return networkFailure(e, manifest.name);
        }
    },
};
