import type { DeliveryResult } from "./types";
import { BlockedUrlError, safeFetch } from "./safe-fetch";

/** Every connector call goes through the guard, fixed vendor addresses included. */
export async function http(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
    const { timeoutMs = 15000, ...rest } = init;
    return safeFetch(url, { ...rest, signal: AbortSignal.timeout(timeoutMs) });
}

export async function readBody(res: Response): Promise<any> {
    const text = await res.text();
    try {
        return text ? JSON.parse(text) : null;
    } catch {
        return text;
    }
}

/**
 * Map a failed vendor response to a retry decision. 408, 429 and 5xx retry; other 4xx do not.
 * The body is dropped on purpose: admins see this text, and the server may not be theirs.
 */
export async function failure(res: Response, label: string): Promise<DeliveryResult> {
    await res.body?.cancel().catch(() => {});
    const retryAfter = Number(res.headers.get("retry-after"));
    return {
        ok: false,
        retryable: res.status === 408 || res.status === 429 || res.status >= 500,
        error: res.status >= 300 && res.status < 400 ? `${label}: the address redirects. Enter the final one.` : `${label}: HTTP ${res.status}`,
        retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
    };
}

export function networkFailure(error: unknown, label: string): DeliveryResult {
    if (error instanceof BlockedUrlError) return { ok: false, retryable: false, error: `${label}: ${error.message}` };
    // Low-level messages can name internal hosts and ports.
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return { ok: false, retryable: true, error: `${label}: ${timedOut ? "no answer in time" : "could not connect"}` };
}

export const skipped = (note: string): DeliveryResult => ({ ok: true, skipped: true, note });

export function basicAuth(user: string, pass: string) {
    return "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
}

export function appBaseUrl(): string {
    return (process.env.APP_URL || process.env.AUTH_URL || "http://localhost:9002").replace(/\/$/, "").replace(/\/api\/auth$/, "");
}
