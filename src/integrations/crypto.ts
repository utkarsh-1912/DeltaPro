import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { HttpError } from "@/lib/errors";

const derive = (secret: string) => createHash("sha256").update(secret).digest();

/** Separate from AUTH_SECRET, so rotating the session secret never makes stored credentials unreadable. */
function key(): Buffer {
    const secret = process.env.INTEGRATIONS_ENCRYPTION_KEY;
    if (!secret || secret.length < 32) throw new HttpError(503, "Connector credentials and bank details can't be stored yet. Set INTEGRATIONS_ENCRYPTION_KEY (32+ random characters) on the server.");
    if (secret === process.env.AUTH_SECRET) throw new HttpError(503, "INTEGRATIONS_ENCRYPTION_KEY must be different from AUTH_SECRET.");
    return derive(secret);
}

/** AES-256-GCM, serialised as v2.<iv>.<tag>.<ciphertext> (base64url). */
export function encryptJson(value: unknown): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key(), iv);
    const enc = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
    return ["v2", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
}

/** v1 rows may be under either secret; `npm run db:reencrypt-credentials` rewrites them as v2. */
export const needsReencryption = (payload: string | null | undefined) => !!payload && !payload.startsWith("v2.");

export function decryptJson<T = Record<string, any>>(payload: string | null | undefined): T {
    if (!payload) return {} as T;
    const [v, iv, tag, data] = payload.split(".");
    if (v !== "v1" && v !== "v2") throw new Error("Unknown credential format");
    const open = (k: Buffer): T => {
        const decipher = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64url"), { authTagLength: 16 });
        decipher.setAuthTag(Buffer.from(tag, "base64url"));
        return JSON.parse(Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8"));
    };
    if (v === "v2") return open(key());
    const secrets = [process.env.INTEGRATIONS_ENCRYPTION_KEY, process.env.AUTH_SECRET].filter((x): x is string => !!x);
    for (const secret of secrets) {
        try { return open(derive(secret)); } catch { /* try the next secret */ }
    }
    throw new Error("Stored credentials can't be decrypted with the configured secrets.");
}

const fieldKey = () => Buffer.from(hkdfSync("sha256", key(), "", "deltapro:personal-fields:v1", 32));

/**
 * Encrypts one personal value (PAN, bank account). `owner` ties it to its row and column, so a
 * value copied to someone else's row can't be read there.
 */
export function sealField(value: string | null | undefined, owner: string): string | null {
    if (!value) return null;
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", fieldKey(), iv).setAAD(Buffer.from(owner));
    const enc = Buffer.concat([c.update(value, "utf8"), c.final()]);
    return ["f1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
}

export const isSealed = (stored: string | null | undefined) => !!stored?.startsWith("f1.");

/** Reads a value written by sealField for the same owner. Anything not sealed is returned as it is. */
export function openField(stored: string | null | undefined, owner: string): string | null {
    if (!stored || !isSealed(stored)) return stored ?? null;
    const [, iv, tag, data] = stored.split(".");
    const d = createDecipheriv("aes-256-gcm", fieldKey(), Buffer.from(iv, "base64url"), { authTagLength: 16 }).setAAD(Buffer.from(owner));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}

export function hmacHex(secret: string, data: string, algo: "sha256" | "sha1" = "sha256"): string {
    return createHmac(algo, secret).update(data).digest("hex");
}

export function safeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
    if (!a || !b) return false;
    const ab = Buffer.from(a);
    const bb = Buffer.from(b);
    return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function authSecret(): string {
    const secret = process.env.AUTH_SECRET;
    if (!secret) throw new Error("AUTH_SECRET is not set.");
    return secret;
}

/** Short-lived signed token (used for OAuth state and sign-up links). Readable by the holder, not forgeable. */
export function signToken(payload: Record<string, unknown>, ttlSeconds: number): string {
    const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString("base64url");
    return `${body}.${hmacHex(authSecret(), body)}`;
}

export function verifyToken<T = Record<string, unknown>>(token: string | null | undefined): T | null {
    if (!token) return null;
    const [body, sig] = token.split(".");
    if (!body || !safeEqual(sig, hmacHex(authSecret(), body))) return null;
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (typeof data.exp !== "number" || data.exp < Date.now() / 1000) return null;
    return data as T;
}

export function maskSecret(value: unknown): string {
    if (typeof value !== "string" || value.length === 0) return "";
    return value.length <= 6 ? "••••" : `••••${value.slice(-4)}`;
}
