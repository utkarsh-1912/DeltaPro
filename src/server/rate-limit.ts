import { createHmac } from "node:crypto";
import { rootPrisma } from "@/lib/prisma";
import { HttpError } from "@/lib/errors";
import { log } from "@/lib/log";

export type Limit = { name: string; max: number; windowSeconds: number };

/** Sign-in counts are per account + IP first, so an attacker can't easily lock the real owner out. */
export const LIMITS = {
    signInAccountIp: { name: "signin:account-ip", max: 10, windowSeconds: 15 * 60 },
    signInIp: { name: "signin:ip", max: 100, windowSeconds: 15 * 60 },
    signInAccount: { name: "signin:account", max: 100, windowSeconds: 60 * 60 },
    signUpIp: { name: "signup:ip", max: 20, windowSeconds: 60 * 60 },
    signUpEmail: { name: "signup:email", max: 3, windowSeconds: 60 * 60 },
    resetIp: { name: "reset:ip", max: 20, windowSeconds: 60 * 60 },
    resetEmail: { name: "reset:email", max: 3, windowSeconds: 60 * 60 },
    assistant: { name: "assistant", max: 60, windowSeconds: 10 * 60 },
    oauthFailedIp: { name: "oauth-failed:ip", max: 100, windowSeconds: 15 * 60 },
    connectApp: { name: "connect-app", max: 60, windowSeconds: 10 * 60 },
    clientRequest: { name: "client-request", max: 10, windowSeconds: 60 * 60 },
    mcp: { name: "mcp", max: 300, windowSeconds: 10 * 60 },
    passwordChange: { name: "password-change", max: 10, windowSeconds: 60 * 60 },
    tokenIp: { name: "token:ip", max: 30, windowSeconds: 60 * 60 },
} satisfies Record<string, Limit>;

/** Keys are keyed hashes, so the table never holds an email or IP address. */
const keyFor = (limit: Limit, id: string) => `${limit.name}:${createHmac("sha256", process.env.AUTH_SECRET || "dev").update(id).digest("base64url")}`;

/**
 * Client address from headers set by our own proxy. On Vercel x-real-ip is set by the platform.
 * Elsewhere the right-most x-forwarded-for entry is the one our proxy added; earlier entries can
 * be forged by the caller. Null when unknown, and then per-IP limits are skipped so that everyone
 * doesn't share one counter.
 */
export function clientIp(headers: Headers): string | null {
    if (process.env.VERCEL) return headers.get("x-real-ip");
    return headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || headers.get("x-real-ip") || null;
}

/** Counts one attempt atomically. Returns seconds to wait when over the limit, otherwise 0. */
export async function hit(limit: Limit, id: string | null): Promise<number> {
    if (!id) return 0;
    try {
        const [row] = await rootPrisma.$queryRaw<{ count: number; wait: number }[]>`
            INSERT INTO "RateLimit" AS r ("key", "count", "resetAt")
            VALUES (${keyFor(limit, id)}, 1, (now() AT TIME ZONE 'utc') + ${limit.windowSeconds} * interval '1 second')
            ON CONFLICT ("key") DO UPDATE SET
                "count" = CASE WHEN r."resetAt" <= (now() AT TIME ZONE 'utc') THEN 1 ELSE r."count" + 1 END,
                "resetAt" = CASE WHEN r."resetAt" <= (now() AT TIME ZONE 'utc') THEN EXCLUDED."resetAt" ELSE r."resetAt" END
            RETURNING "count", CEIL(EXTRACT(EPOCH FROM ("resetAt" - (now() AT TIME ZONE 'utc'))))::int AS wait`;
        return row.count > limit.max ? Math.max(1, row.wait) : 0;
    } catch (e) {
        // A broken limiter must not lock everyone out, but it must be loud.
        log.error("rate_limit.not_enforced", e);
        return 0;
    }
}

export async function clear(limit: Limit, id: string | null) {
    if (id) await rootPrisma.rateLimit.deleteMany({ where: { key: keyFor(limit, id) } }).catch(() => {});
}

/** Throws 429 when any of the limits is exceeded. */
export async function enforce(...checks: [Limit, string | null][]) {
    const waits = await Promise.all(checks.map(([l, id]) => hit(l, id)));
    const wait = Math.max(0, ...waits);
    if (wait > 0) throw new HttpError(429, `Too many attempts. Try again in ${Math.ceil(wait / 60)} minute${wait > 60 ? "s" : ""}.`, { retryAfter: wait });
}
