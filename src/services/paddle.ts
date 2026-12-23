import { HttpError } from "@/lib/errors";
import { log } from "@/lib/log";
import { hmacHex, safeEqual } from "@/integrations/crypto";

export type PaidPlan = "GROWTH" | "ENTERPRISE";

export type PaddleSubscription = {
    id: string;
    status: string;
    customer_id: string;
    items: { price: { id: string }; quantity: number }[];
    current_billing_period: { ends_at: string } | null;
    scheduled_change: { action: string; effective_at: string } | null;
};
export type PaddleTransaction = { id: string; status: string; subscription_id: string | null };

/** Billing settings, or null while any of them is missing: then nothing is sold and plans are changed by hand. */
export function billingConfig() {
    const { PADDLE_API_KEY: apiKey, PADDLE_CLIENT_TOKEN: clientToken, PADDLE_WEBHOOK_SECRET: webhookSecret, PADDLE_PRICE_GROWTH: GROWTH, PADDLE_PRICE_ENTERPRISE: ENTERPRISE } = process.env;
    if (!apiKey || !clientToken || !webhookSecret || !GROWTH || !ENTERPRISE) return null;
    return { apiKey, clientToken, webhookSecret, prices: { GROWTH, ENTERPRISE } as Record<PaidPlan, string>, sandbox: apiKey.startsWith("pdl_sdbx_") };
}

export function requireBilling() {
    const config = billingConfig();
    if (!config) throw new HttpError(503, "Paying online isn't set up yet. Contact us to change your plan.");
    return config;
}

/** One call to Paddle. Problems become a plain message; Paddle's own answer only reaches the log as a code. */
export async function paddle<T>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown, signal = AbortSignal.timeout(10_000)): Promise<T> {
    const { apiKey, sandbox } = requireBilling();
    let res: Response, json: any;
    try {
        res = await fetch(`https://${sandbox ? "sandbox-api" : "api"}.paddle.com${path}`, {
            method, signal,
            headers: { Authorization: `Bearer ${apiKey}`, "Paddle-Version": "1", ...(body ? { "Content-Type": "application/json" } : {}) },
            body: body ? JSON.stringify(body) : undefined,
        });
        json = await res.json();
    } catch (e) {
        log.error("paddle.unreachable", e, { method, path });
        throw new HttpError(502, "Our payment provider didn't answer. Check your plan here before you try again.");
    }
    if (res.ok) return json.data;
    const code = String(json?.error?.code ?? res.status);
    log.error("paddle.refused", new Error(code), { method, path, status: res.status, requestId: json?.meta?.request_id });
    if (code === "subscription_payment_declined") throw new HttpError(402, "The card was declined, so nothing changed. Update the card and try again.");
    throw new HttpError(502, "Our payment provider couldn't do that. Try again in a few minutes, or contact us.");
}

// Paddle retries for about two days and doesn't say whether a retry is signed again. An old event is harmless,
// because we only take an id from it and ask Paddle for the current state, so the window outlasts the retries.
const MAX_AGE_S = 3 * 86400;

/** Checks the Paddle-Signature header, "ts=...;h1=...", with one h1 per secret while Paddle rotates them. */
export function verifySignature(rawBody: string, header: string | null, secret: string, now = Date.now()): boolean {
    const parts = (header ?? "").split(";").map(p => p.split("="));
    const ts = parts.find(([k]) => k === "ts")?.[1] ?? "";
    const age = now / 1000 - Number(ts);
    if (!/^\d+$/.test(ts) || age > MAX_AGE_S || age < -300) return false;
    const expected = hmacHex(secret, `${ts}:${rawBody}`);
    return parts.some(([k, v]) => k === "h1" && safeEqual(v, expected));
}

export type Price = { amount: number; currency: string };
const priceCache = new Map<string, { until: number; price: Promise<Price | null> }>();

async function fetchPrice(id: string): Promise<Price | null> {
    try {
        const p = await paddle<{ unit_price: { amount: string; currency_code: string }; billing_cycle: { interval: string; frequency: number } | null }>("GET", `/prices/${encodeURIComponent(id)}`, undefined, AbortSignal.timeout(4000));
        if (p.billing_cycle?.interval !== "month" || p.billing_cycle.frequency !== 1) throw new Error("The price isn't billed monthly.");
        // Paddle counts in the smallest unit: cents for USD, whole yen for JPY.
        const currency = p.unit_price.currency_code;
        const decimals = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
        return { amount: Number(p.unit_price.amount) / 10 ** decimals, currency };
    } catch (e) {
        log.error("billing.price_unavailable", e, { priceId: id });
        return null;
    }
}

/** Monthly price per person, kept for an hour. A failure shows no price and is tried again after a minute. */
export async function getPrice(id: string): Promise<Price | null> {
    const hit = priceCache.get(id);
    if (hit && hit.until > Date.now()) return hit.price;
    const entry = { until: Date.now() + 3600_000, price: fetchPrice(id) };
    priceCache.set(id, entry);
    const price = await entry.price;
    if (!price) entry.until = Date.now() + 60_000;
    return price;
}
