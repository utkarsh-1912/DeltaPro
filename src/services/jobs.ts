import { prisma, rootPrisma } from "@/lib/prisma";
import { HttpError } from "@/lib/errors";
import { alert, log } from "@/lib/log";
import { runAsSystem, runWithTenant } from "@/server/context";
import { connectorFeature, hasFeature } from "@/server/plans";
import { dispatchPending } from "@/integrations/dispatcher";
import { runPullSync } from "@/integrations/admin";
import { getConnector } from "@/integrations/registry";
import { autoLogoutStale } from "./attendance";
import { billingRepairs } from "./billing";
import { currentLeaveYear, syncBalances } from "./leave-policies";
import { removeForgottenFiles } from "./storage";

const PULL_INTERVAL_MS = 6 * 3600 * 1000;

/** Runs items a few at a time, so one slow organization or vendor can't hold up the rest. */
export async function inParallel<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
    const queue = [...items];
    await Promise.all(Array.from({ length: Math.min(size, queue.length) }, async () => {
        for (let next = queue.shift(); next !== undefined; next = queue.shift()) await fn(next);
    }));
}

/** Runs a function once per active organization, each inside its own tenant context. */
async function forEachOrganization<T>(fn: (orgId: string) => Promise<T>) {
    const orgs = await rootPrisma.organization.findMany({ where: { status: "ACTIVE" }, select: { id: true } });
    const out: Record<string, T | { error: string }> = {};
    let failed = 0;
    await inParallel(orgs, 4, async org => {
        try {
            out[org.id] = await runWithTenant(org.id, () => fn(org.id));
        } catch (e) {
            log.error("job.organization_failed", e, { orgId: org.id });
            out[org.id] = { error: e instanceof Error ? e.message : String(e) };
            failed++;
        }
    });
    // One organization's trouble stays its own. All of them failing is ours, and must show in the health check.
    if (orgs.length && failed === orgs.length) throw new Error(`Failed for all ${failed} organizations.`);
    return out;
}

export const JOBS: Record<string, () => Promise<unknown>> = {
    /** Every minute: fan out new events and retry due deliveries. */
    dispatch: () => dispatchPending(),
    /** Every 15 minutes: close sessions left open past each organization's limit. */
    "auto-logout": () => forEachOrganization(() => autoLogoutStale()),
    /** Hourly: pull-based HRIS syncs that are due (every 6 hours each), for plans that include them. */
    sync: async () => {
        const integrations = await runAsSystem(() => rootPrisma.integration.findMany({ where: { enabled: true } }));
        const plans = new Map((await rootPrisma.organization.findMany({ select: { id: true, plan: true } })).map(o => [o.id, o.plan]));
        const out: Record<string, unknown> = {};
        await inParallel(integrations, 4, async i => {
            if (!getConnector(i.provider)?.pullSync) return;
            const feature = connectorFeature(i.provider);
            if (feature && !hasFeature(i.organizationId ? plans.get(i.organizationId) : null, feature)) return;
            if (i.lastSyncAt && Date.now() - i.lastSyncAt.getTime() < PULL_INTERVAL_MS) return;
            try {
                const r = await runWithTenant(i.organizationId, () => runPullSync(i));
                out[i.id] = { total: r.total, failed: r.failed };
            } catch (e) {
                log.error("job.sync_failed", e, { integrationId: i.id });
                out[i.id] = { error: e instanceof Error ? e.message : String(e) };
            }
        });
        return out;
    },
    /** Daily: gives everyone this year's leave, so nobody misses a carry-over because they never opened the page. */
    leave: () => forEachOrganization(async () => ({ short: (await syncBalances(prisma, await currentLeaveYear())).length })),
    /** Daily: asks Paddle about every subscription and recent checkout, in case a webhook never arrived. */
    billing: async () => {
        const repairs = await billingRepairs();
        let failed = 0;
        await inParallel(repairs, 4, async r => {
            try {
                await r.run();
            } catch (e) {
                log.error("job.billing_failed", e, { id: r.id });
                failed++;
            }
        });
        if (repairs.length && failed === repairs.length) throw new Error(`Failed for all ${failed} subscriptions and checkouts.`);
        return { checked: repairs.length, failed };
    },
    /** Daily housekeeping: drop dispatched events and finished deliveries after 30 days. */
    cleanup: () =>
        runAsSystem(async () => {
            const cutoff = new Date(Date.now() - 30 * 86400000);
            const deliveries = await rootPrisma.delivery.deleteMany({ where: { status: "DONE", updatedAt: { lt: cutoff } } });
            const events = await rootPrisma.outboxEvent.deleteMany({ where: { status: "DISPATCHED", createdAt: { lt: cutoff }, deliveries: { none: {} } } });
            const inbound = await rootPrisma.inboundEvent.deleteMany({ where: { receivedAt: { lt: cutoff } } });
            const limits = await rootPrisma.rateLimit.deleteMany({ where: { resetAt: { lt: new Date() } } });
            const tokens = await rootPrisma.verificationToken.deleteMany({ where: { expires: { lt: new Date() } } });
            const notes = await rootPrisma.notification.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 180 * 86400000) } } });
            // Connected apps: spent codes and tokens, then connections nothing can use any more. The audit log keeps the history.
            const now = new Date(), yesterday = new Date(Date.now() - 86400000);
            await rootPrisma.oAuthCode.deleteMany({ where: { expiresAt: { lt: yesterday } } });
            await rootPrisma.oAuthToken.deleteMany({ where: { expiresAt: { lt: now } } });
            await rootPrisma.oAuthGrant.deleteMany({ where: { createdAt: { lt: yesterday }, tokens: { none: {} }, codes: { none: {} } } });
            await rootPrisma.pendingAction.deleteMany({ where: { expiresAt: { lt: cutoff } } });
            const files = await removeForgottenFiles();
            return { files, notifications: notes.count, deliveries: deliveries.count, events: events.count, inbound: inbound.count, limits: limits.count, tokens: tokens.count };
        }),
};

/** How long each job may go without a success before /api/health complains. Daily, with some slack. */
const MAX_AGE_MS = 26 * 3600 * 1000;
const RUN_BY_ALL = ["auto-logout", "dispatch", "sync", "leave", "billing"];
/** These read a lot, so once a day is enough however often "all" is called. */
const DAILY = ["leave", "billing"];
export const SCHEDULED = [...RUN_BY_ALL, "cleanup"];

/** Runs one job and records how it went. The first failure after a success sends an alert. */
async function recorded(name: string) {
    const startedAt = new Date();
    const before = await rootPrisma.jobRun.upsert({ where: { name }, create: { name, startedAt }, update: { startedAt, finishedAt: null } });
    try {
        const result = await JOBS[name]();
        const now = new Date();
        await rootPrisma.jobRun.update({ where: { name }, data: { finishedAt: now, lastOkAt: now, error: null } });
        log.info("job.finished", { job: name, ms: Date.now() - startedAt.getTime() });
        return result;
    } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        await rootPrisma.jobRun.update({ where: { name }, data: { finishedAt: new Date(), error: error.slice(0, 500) } });
        log.error("job.failed", e, { job: name });
        if (!before.error) await alert(`Scheduled job "${name}" failed: ${error.slice(0, 200)}`);
        return { error };
    }
}

export async function runJob(name: string) {
    if (name !== "all" && !JOBS[name]) throw new HttpError(404, `Unknown job. Use one of: all, ${Object.keys(JOBS).join(", ")}`);
    const result: Record<string, unknown> = {};
    for (const job of name === "all" ? RUN_BY_ALL : [name]) {
        const last = name === "all" && DAILY.includes(job) ? (await rootPrisma.jobRun.findUnique({ where: { name: job } }))?.lastOkAt : null;
        result[job] = last && Date.now() - last.getTime() < 20 * 3600 * 1000 ? "not due" : await recorded(job);
    }
    return result;
}

/** For an uptime monitor: is the database reachable, and is every scheduled job running? */
export async function health() {
    const [runs, dead] = await Promise.all([
        rootPrisma.jobRun.findMany(),
        rootPrisma.delivery.count({ where: { status: "DEAD", updatedAt: { gte: new Date(Date.now() - 86400000) } } }),
    ]);
    const jobs = Object.fromEntries(SCHEDULED.map(name => {
        const run = runs.find(r => r.name === name);
        const fresh = !!run?.lastOkAt && Date.now() - run.lastOkAt.getTime() < MAX_AGE_MS;
        return [name, !run ? "never run" : run.error ? "failing" : fresh ? "ok" : "overdue"];
    }));
    return { ok: Object.values(jobs).every(s => s === "ok"), jobs, deadDeliveriesToday: dead };
}
