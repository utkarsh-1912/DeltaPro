import { z } from "zod";
import { rootPrisma } from "@/lib/prisma";
import { HttpError } from "@/lib/errors";
import { log } from "@/lib/log";
import { BlockedUrlError, checkUrl, safeFetch } from "@/integrations/safe-fetch";

/**
 * Client ID Metadata Documents: a client's id is the https address of a JSON file describing it.
 * There is no registration. https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration
 */
const MAX_BYTES = 10 * 1024;
const MIN_CACHE_SECONDS = 5 * 60;
const MAX_CACHE_SECONDS = 24 * 3600;

export type OAuthClientInfo = { id: string; name: string; host: string; redirectUris: string[] };

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

/** https anywhere public, or http on this computer. App-specific schemes are refused: any app can claim one. */
export function isRedirectUri(value: string): boolean {
    if (value.length > 2000 || value.includes("#")) return false;
    try {
        const url = new URL(value);
        if (url.username || url.password) return false;
        if (url.protocol === "http:") return LOOPBACK.includes(url.hostname);
        return !!checkUrl(value);
    } catch {
        return false;
    }
}

export const isLoopback = (uri: string) => LOOPBACK.includes(new URL(uri).hostname);

/** Character for character. Only a loopback address may differ, and only in its port (RFC 8252, section 7.3). */
export function redirectMatches(registered: string[], requested: string): boolean {
    if (!isRedirectUri(requested)) return false;
    if (registered.includes(requested)) return true;
    const want = new URL(requested);
    if (want.protocol !== "http:") return false;
    const withoutPort = (u: string) => u.replace(/^(http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]))(?::\d{1,5})?(?=[/?]|$)/, "$1");
    return registered.some(r => isRedirectUri(r) && r.startsWith("http:") && withoutPort(r) === withoutPort(requested));
}

/** Names are shown to people deciding whether to trust a client, so nothing invisible or reversing gets through. */
const INVISIBLE = new RegExp("[\\p{C}\\p{Zl}\\p{Zp}]", "gu");
const cleanName = (s: string) => s.replace(INVISIBLE, "").replace(/\s+/g, " ").trim();

const documentSchema = z.object({
    client_id: z.string(),
    client_name: z.string().transform(cleanName).pipe(z.string().min(1).max(80)),
    redirect_uris: z.array(z.string()).min(1).max(20),
    token_endpoint_auth_method: z.literal("none").optional(),
    grant_types: z.array(z.string()).optional(),
    response_types: z.array(z.string()).optional(),
    client_secret: z.undefined({ invalid_type_error: "must not contain a secret" }),
}).refine(d => !d.grant_types || d.grant_types.includes("authorization_code"), "must use the authorization_code grant")
    .refine(d => !d.response_types || d.response_types.includes("code"), "must use the code response type")
    .refine(d => d.redirect_uris.every(isRedirectUri), "has a redirect address that is not https or this computer");

/** Checks the id itself. Throws a readable 400. */
export function assertClientId(id: string): URL {
    const refuse = (why: string) => new HttpError(400, `This app identified itself incorrectly: ${why}`);
    if (id.length > 500) throw refuse("its address is too long.");
    let url: URL;
    try { url = checkUrl(id); } catch (e) { throw refuse(e instanceof BlockedUrlError ? e.message : "its address is not valid."); }
    // `href` differs when the text had dot segments, odd casing or an explicit port, which would make two ids for one document.
    if (url.pathname === "/" || url.search || url.hash || id.includes("#") || id.includes("?") || url.href !== id) throw refuse("its address must be a plain https address with a path.");
    return url;
}

/** Reads and checks a metadata document. Exported for tests. */
function parseClientDocument(id: string, body: unknown): OAuthClientInfo {
    const doc = documentSchema.safeParse(body);
    if (!doc.success) throw new HttpError(400, `This app's description can't be used: ${doc.error.issues[0].path.join(".") || "it"} ${doc.error.issues[0].message}.`);
    if (doc.data.client_id !== id) throw new HttpError(400, "This app's description belongs to a different app.");
    return { id, name: doc.data.client_name, host: new URL(id).hostname, redirectUris: doc.data.redirect_uris };
}

function cacheSeconds(headers: Headers): number {
    const control = headers.get("cache-control") ?? "";
    if (/no-store|no-cache/i.test(control)) return MIN_CACHE_SECONDS;
    const age = Number(/max-age=(\d+)/i.exec(control)?.[1] ?? 3600);
    return Math.min(MAX_CACHE_SECONDS, Math.max(MIN_CACHE_SECONDS, age));
}

async function readLimited(res: Response): Promise<string> {
    const reader = res.body?.getReader();
    if (!reader) return "";
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_BYTES) {
            await reader.cancel().catch(() => {});
            throw new HttpError(400, "This app's description is too large.");
        }
        chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
}

/** The client's description, from the cache or its own address. A failed refresh is an error: a stale copy is never used. */
export async function loadClient(id: string): Promise<OAuthClientInfo> {
    assertClientId(id);
    const cached = await rootPrisma.oAuthClient.findUnique({ where: { id } });
    if (cached && cached.expiresAt > new Date()) return parseClientDocument(id, cached.metadata);

    let info: OAuthClientInfo;
    let seconds: number;
    try {
        const res = await safeFetch(id, { headers: { Accept: "application/json", "User-Agent": "DeltaPro" }, signal: AbortSignal.timeout(8000) });
        if (res.status !== 200 || !/^application\/([\w.-]+\+)?json\b/i.test(res.headers.get("content-type") ?? "")) {
            await res.body?.cancel().catch(() => {});
            throw new HttpError(400, "This app's description could not be read from its address.");
        }
        const text = await readLimited(res);
        let body: unknown;
        try { body = JSON.parse(text); } catch { throw new HttpError(400, "This app's description is not valid JSON."); }
        info = parseClientDocument(id, body);
        seconds = cacheSeconds(res.headers);
    } catch (e) {
        if (e instanceof HttpError) throw e;
        log.error("oauth.client_unreachable", e instanceof BlockedUrlError ? e.message : "fetch failed", { host: new URL(id).hostname });
        throw new HttpError(400, "This app's description could not be read from its address. Try again, or ask the app's maker.");
    }
    const metadata = { client_id: id, client_name: info.name, redirect_uris: info.redirectUris };
    const times = { fetchedAt: new Date(), expiresAt: new Date(Date.now() + seconds * 1000) };
    await rootPrisma.oAuthClient.upsert({ where: { id }, create: { id, metadata, ...times }, update: { metadata, ...times } });
    return info;
}

/** Names for ids we have met before. Never fetches. */
export async function clientNames(ids: string[]): Promise<Map<string, string>> {
    const rows = await rootPrisma.oAuthClient.findMany({ where: { id: { in: [...new Set(ids)] } } });
    return new Map(rows.map(r => [r.id, String((r.metadata as { client_name?: string }).client_name ?? new URL(r.id).hostname)]));
}
