import { z } from "zod";
import { Role, type Organization, type Plan } from "@prisma/client";
import { audit, notify } from "@/lib/activity";
import { HttpError } from "@/lib/errors";
import { alert, log } from "@/lib/log";
import { prisma, rootPrisma } from "@/lib/prisma";
import { runWithTenant } from "@/server/context";
import { LIVE_SUBSCRIPTION, PLANS } from "@/server/plans";
import { freshOrganization, lockOrganization, seatsUsed } from "./organizations";
import { billingConfig, getPrice, paddle, requireBilling, verifySignature, type PaddleSubscription, type PaddleTransaction, type PaidPlan } from "./paddle";

/**
 * Subscriptions are sold and charged by Paddle; this copies what it says onto the organization.
 * Anyone can open a Paddle checkout with our browser token and any custom data, so a payment only
 * counts for an organization when our own server started that checkout (a BillingCheckout row).
 */

type Actor = { id: string; role: Role };
const isLive = (status: string) => LIVE_SUBSCRIPTION.includes(status);
const DAY_MS = 86400_000;

// ---------- Copying a subscription from Paddle ----------

/** The part of a subscription that pays for a plan. */
function planItem(sub: PaddleSubscription) {
    const prices = Object.entries(requireBilling().prices) as [PaidPlan, string][];
    for (const item of sub.items) {
        const plan = prices.find(([, id]) => id === item.price.id)?.[0];
        if (plan) return { item, plan, seats: item.quantity };
    }
    return null;
}

/** Writes one answer from Paddle, read at `at`, onto the organization. Safe to repeat and to run twice at once. */
async function apply(orgId: string, sub: PaddleSubscription, at: Date, actorId: string | null) {
    const live = isLive(sub.status);
    const problem = await runWithTenant(orgId, () => prisma.$transaction(async tx => {
        await lockOrganization(tx, orgId);
        const org = await tx.organization.findUniqueOrThrow({ where: { id: orgId } });
        const row = await tx.subscription.findUnique({ where: { organizationId: orgId } });
        const known = row?.id === sub.id ? row : null;
        // A subscription sold at a price we have since replaced keeps its plan, so renewals and cancelling still count.
        const bought = planItem(sub) ?? known;
        if (!bought) return `pays for subscription ${sub.id}, which has no price we sell. Nothing was changed`;
        if (known && known.checkedAt > at) return; // someone wrote a newer answer meanwhile
        if (!known && !live) return; // over before it was ever used here
        if (!known && row && isLive(row.status)) return `has a second live subscription, ${sub.id}, next to ${row.id}. Cancel and refund one`;
        const wasLive = !!known && isLive(known.status);
        if (live && !wasLive && org.plan !== "STARTER") return `pays for subscription ${sub.id} but was put on ${org.plan} by hand. Nothing was changed`;

        const data = {
            customerId: sub.customer_id,
            plan: bought.plan,
            status: sub.status,
            seats: bought.seats,
            currentPeriodEnd: sub.current_billing_period ? new Date(sub.current_billing_period.ends_at) : null,
            endsAt: sub.scheduled_change?.action === "cancel" ? new Date(sub.scheduled_change.effective_at) : null,
            checkedAt: at,
        };
        if (known) await tx.subscription.update({ where: { id: sub.id }, data });
        else {
            await tx.subscription.deleteMany({ where: { organizationId: orgId } }); // an older one that has ended
            await tx.subscription.create({ data: { id: sub.id, ...data } });
        }

        // Once it has ended, the plan is no longer ours to set: someone may have changed it by hand since.
        const next: { plan: Plan; seatLimit: number | null } | null = live ? { plan: bought.plan, seatLimit: bought.seats } : wasLive ? { plan: "STARTER", seatLimit: null } : null;
        if (next && (next.plan !== org.plan || next.seatLimit !== org.seatLimit)) {
            await tx.organization.update({ where: { id: orgId }, data: next });
            await audit(tx, actorId, next.plan !== org.plan ? "organization.plan_changed" : "organization.updated", "Organization", orgId, { from: org.plan, ...next, subscriptionId: sub.id });
        }

        const overdue = sub.status === "past_due" && known?.status !== "past_due";
        if (!overdue && (live || !wasLive)) return;
        const admins = await tx.user.findMany({ where: { role: Role.ADMIN, isActive: true }, select: { id: true } });
        for (const a of admins) {
            if (overdue) await notify(tx, a.id, "Your payment didn't go through", "Update the card in Organization, Plan. We'll try again, and the plan ends if it keeps failing.", "alert");
            else await notify(tx, a.id, `Your ${PLANS[bought.plan].name} plan has ended`, "You're on Starter now. Nothing was deleted, and it all comes back if you subscribe again.", "alert");
        }
    }));
    await freshOrganization(orgId);
    if (problem) await alert(`Organization ${orgId} ${problem}.`);
}

/** Which organization a new subscription belongs to: the one whose checkout created it. */
async function organizationFor(subscriptionId: string, signal?: AbortSignal) {
    const transactions = await paddle<PaddleTransaction[]>("GET", `/transactions?subscription_id=${encodeURIComponent(subscriptionId)}&order_by=id[ASC]&per_page=30`, undefined, signal);
    const ids = transactions.filter(t => t.subscription_id === subscriptionId).map(t => t.id);
    return (await rootPrisma.billingCheckout.findFirst({ where: { id: { in: ids } } }))?.organizationId ?? null;
}

/** Asks Paddle for a subscription's current state and copies it, whatever order the events came in. */
export async function syncSubscription(id: string, { signal, actorId = null }: { signal?: AbortSignal; actorId?: string | null } = {}): Promise<PaddleSubscription> {
    const at = new Date();
    const sub = await paddle<PaddleSubscription>("GET", `/subscriptions/${encodeURIComponent(id)}`, undefined, signal);
    const row = await rootPrisma.subscription.findUnique({ where: { id } });
    const orgId = row?.organizationId ?? (await organizationFor(id, signal));
    if (!orgId) {
        log.info("billing.subscription_not_ours", { subscriptionId: id });
        return sub;
    }
    if (!row && isLive(sub.status)) {
        // Our copy of an earlier subscription may be out of date, so check it really is live before keeping it instead.
        const other = await rootPrisma.subscription.findUnique({ where: { organizationId: orgId } });
        if (other && other.id !== id && isLive(other.status)) await syncSubscription(other.id, { signal });
    }
    await apply(orgId, sub, at, actorId);
    return sub;
}

const envelope = z.object({ event_type: z.string(), data: z.object({ id: z.string() }) });

/** Paddle's webhook. Anything but a 200 within 5 seconds is sent again, so all calls to Paddle share 4. */
export async function handleWebhook(rawBody: string, signature: string | null) {
    const { webhookSecret } = requireBilling();
    if (!verifySignature(rawBody, signature, webhookSecret)) throw new HttpError(401, "Invalid signature.");
    let event: z.infer<typeof envelope>;
    try {
        event = envelope.parse(JSON.parse(rawBody));
    } catch {
        throw new HttpError(400, "Not a Paddle event.");
    }
    if (event.event_type.startsWith("subscription.")) await syncSubscription(event.data.id, { signal: AbortSignal.timeout(4000) });
}

/** What the daily job checks: every subscription that hasn't ended, and checkouts whose first webhook may be missing. */
export async function billingRepairs(): Promise<{ id: string; run: () => Promise<unknown> }[]> {
    if (!billingConfig()) return [];
    const [subscriptions, checkouts] = await Promise.all([
        rootPrisma.subscription.findMany({ where: { status: { not: "canceled" } }, select: { id: true } }),
        rootPrisma.billingCheckout.findMany({
            where: { createdAt: { gt: new Date(Date.now() - 3 * DAY_MS) }, organization: { NOT: { subscription: { status: { in: LIVE_SUBSCRIPTION } } } } },
            select: { id: true, organizationId: true },
        }),
    ]);
    return [
        ...subscriptions.map(s => ({ id: s.id, run: () => syncSubscription(s.id) })),
        ...checkouts.map(c => ({ id: c.id, run: () => runWithTenant(c.organizationId, () => confirmCheckout(c.id)) })),
    ];
}

// ---------- What an admin can do ----------

function assertAdmin(actor: Actor) {
    if (actor.role !== Role.ADMIN) throw new HttpError(403, "Only an admin can change the subscription.");
}

async function assertSeats(org: Organization, plan: PaidPlan, seats: number) {
    if (!Number.isInteger(seats) || seats < 1) throw new HttpError(400, "Choose at least 1 seat.");
    const used = await seatsUsed(org.id);
    if (seats < used) throw new HttpError(409, `You have ${used} active people, so you need at least ${used} seats. Deactivate someone first to buy fewer.`);
    const most = PLANS[plan].seats;
    if (most !== null && seats > most) throw new HttpError(409, `The ${PLANS[plan].name} plan is for up to ${most} people.`);
}

/** Needs an organization in context, like everything below. */
const currentSubscription = () => prisma.subscription.findFirst();

/** The subscription and prices as the Plan tab shows them. */
export async function billingOverview() {
    const prices = billingConfig()?.prices;
    const [row, GROWTH, ENTERPRISE] = await Promise.all([currentSubscription(), prices ? getPrice(prices.GROWTH) : null, prices ? getPrice(prices.ENTERPRISE) : null]);
    return {
        on: !!prices,
        prices: { GROWTH, ENTERPRISE },
        subscription: row && { status: row.status, live: isLive(row.status), plan: row.plan, seats: row.seats, currentPeriodEnd: row.currentPeriodEnd, endsAt: row.endsAt },
    };
}

/** Creates the transaction the browser then opens. Recording it here is what ties the payment to this organization. */
export async function startCheckout(actor: Actor, org: Organization, { plan, seats }: { plan: PaidPlan; seats: number }) {
    assertAdmin(actor);
    const { prices, clientToken, sandbox } = requireBilling();
    await assertSeats(org, plan, seats);
    // A payment made minutes ago may not have reached us yet, and nobody should pay twice.
    const recent = await prisma.billingCheckout.findMany({ where: { createdAt: { gt: new Date(Date.now() - DAY_MS) } }, orderBy: { createdAt: "desc" }, take: 3 });
    for (const c of recent) if ((await confirmCheckout(c.id)) === "paid") throw new HttpError(409, "We're still confirming a payment you made. Try again in a minute.");
    const now = await freshOrganization(org.id);
    const row = await currentSubscription();
    if (row && isLive(row.status)) throw new HttpError(409, "You already have a subscription. Change its seats or plan instead.");
    if (now?.plan !== "STARTER") throw new HttpError(409, "Your plan was set up with us directly. Contact us to pay for it online.");

    const transaction = await paddle<PaddleTransaction>("POST", "/transactions", {
        items: [{ price_id: prices[plan], quantity: seats }],
        custom_data: { organization_id: org.id }, // only for people reading Paddle's dashboard; never trusted here
    });
    await prisma.billingCheckout.create({ data: { id: transaction.id, plan, createdById: actor.id } });
    return { transactionId: transaction.id, token: clientToken, sandbox };
}

/**
 * Looks up one of this organization's own checkouts, for when the browser is back before the webhook.
 * open: not paid. paid: Paddle is still setting up the subscription. done: it's on the organization.
 * review: paid, but a person has to look at it.
 */
export async function confirmCheckout(transactionId: string): Promise<"open" | "paid" | "done" | "review"> {
    const checkout = await prisma.billingCheckout.findFirst({ where: { id: transactionId } });
    if (!checkout) throw new HttpError(404, "Checkout not found.");
    const transaction = await paddle<PaddleTransaction>("GET", `/transactions/${encodeURIComponent(checkout.id)}`);
    if (!transaction.subscription_id) return ["paid", "completed"].includes(transaction.status) ? "paid" : "open";
    await syncSubscription(transaction.subscription_id, { actorId: checkout.createdById });
    return (await currentSubscription())?.id === transaction.subscription_id ? "done" : "review";
}

/** Changes seats, plan or both. Paddle charges or credits the difference for the rest of the period straight away. */
export async function changeSubscription(actor: Actor, org: Organization, { plan, seats }: { plan: PaidPlan; seats: number }) {
    assertAdmin(actor);
    const { prices } = requireBilling();
    const row = await currentSubscription();
    if (!row || !isLive(row.status)) throw new HttpError(409, "You don't have a subscription to change.");
    await assertSeats(org, plan, seats);
    const sub = await syncSubscription(row.id);
    const current = planItem(sub);
    if (!isLive(sub.status) || !current) throw new HttpError(409, "This subscription can't be changed here. Contact us.");
    if (sub.status === "past_due") throw new HttpError(409, "Pay the overdue payment first. Then you can change your plan.");
    if (sub.scheduled_change) throw new HttpError(409, "Your subscription is set to end or pause. Undo that in billing first.");
    if (current.plan === plan && current.seats === seats) return;
    const trial = sub.status === "trialing";
    if (trial && current.plan !== plan) throw new HttpError(409, "You can change the plan once the trial is over.");

    const updated = await paddle<PaddleSubscription>("PATCH", `/subscriptions/${encodeURIComponent(sub.id)}`, {
        // Paddle drops every item that isn't listed.
        items: sub.items.map(i => (i === current.item ? { price_id: prices[plan], quantity: seats } : { price_id: i.price.id, quantity: i.quantity })),
        proration_billing_mode: trial ? "do_not_bill" : "prorated_immediately",
        on_payment_failure: "prevent_change",
    }, AbortSignal.timeout(25_000)); // it charges the card before it answers
    await apply(org.id, updated, new Date(), actor.id);
}

/** A temporary link to Paddle's billing pages: invoices, card, cancelling. */
export async function openPortal(actor: Actor, page: "overview" | "card" | "cancel") {
    assertAdmin(actor);
    const row = await currentSubscription();
    if (!row) throw new HttpError(404, "You don't have a subscription yet.");
    const { urls } = await paddle<{ urls: { general: { overview: string }; subscriptions: { id: string; cancel_subscription: string; update_subscription_payment_method: string }[] } }>("POST", `/customers/${encodeURIComponent(row.customerId)}/portal-sessions`, { subscription_ids: [row.id] });
    const links = urls.subscriptions.find(s => s.id === row.id);
    return { url: (page === "card" ? links?.update_subscription_payment_method : page === "cancel" ? links?.cancel_subscription : null) ?? urls.general.overview };
}
