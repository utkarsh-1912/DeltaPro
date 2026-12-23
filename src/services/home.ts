import { WorkerType, type Organization } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isPeopleAdmin, type SessionUser } from "@/lib/api";
import { log } from "@/lib/log";
import { countryName, formatDay, formatDayRange, formatMoment, formatMoney, localNow } from "@/lib/region";
import { MAX_PAGE_SIZE } from "@/lib/paging";
import { hasFeature } from "@/server/plans";
import { attendanceWeek, listRegularizations } from "./attendance-queries";
import { listDocuments } from "./documents";
import { listExpenseClaims } from "./expenses";
import { listInvoices } from "./invoices";
import { getBalances, listApprovals, listLeaveRequests } from "./leave";
import { myChecklistTasks } from "./onboarding";
import { myReviews } from "./performance";
import { regionForUser } from "./region";
import { listCovers } from "./scheduling/cover";
import { addDay } from "./scheduling/guard";
import { mySchedule } from "./scheduling/rotas";
import { listSwapRequests } from "./scheduling/swaps";
import { openTasksOf } from "./workspace";

/** One thing the person can act on. `due` is the day it stops being useful to wait. */
export type WorkItem = {
    id: string;
    module: string;
    title: string;
    detail: string;
    reason: string;
    due: string | null;
    href: string;
    /** Set when it can be answered from the list. Sent as a PATCH. */
    decide?: { url: string; approve: Record<string, unknown>; reject: Record<string, unknown> };
};
export type Urgency = "now" | "week" | "later";
export type RankedItem = WorkItem & { urgency: Urgency };

const SHOWN = 40;

/** Earliest deadline first; things without one come last, oldest source order kept. */
export function rank(items: WorkItem[], today: string): RankedItem[] {
    const tomorrow = addDay(today, 1), week = addDay(today, 7);
    return items
        .map((item, i) => ({ item, i, urgency: (!item.due ? "later" : item.due <= tomorrow ? "now" : item.due <= week ? "week" : "later") as Urgency }))
        .sort((a, b) => (a.item.due ?? "9999").localeCompare(b.item.due ?? "9999") || a.i - b.i)
        .map(({ item, urgency }) => ({ ...item, urgency }));
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

export async function homeOverview(actor: SessionUser, org: Organization) {
    const region = await regionForUser(actor.id);
    const { day: today } = localNow(region.timezone);
    const nice = (d: string | Date) => formatDay(d, region, "short");
    const until = (due: string, what: string) => (due < today ? `${what} on ${nice(due)}` : due === today ? `${what} today` : due === addDay(today, 1) ? `${what} tomorrow` : `${what} on ${nice(due)}`);
    const has = (f: Parameters<typeof hasFeature>[1]) => hasFeature(org.plan, f);

    // Lists come a page at a time. This counts what is waiting beyond the pages read here, so the total stays right.
    let beyond = 0;
    const first = <T>({ items, total }: { items: T[]; total: number }) => { beyond += total - items.length; return items; };
    const sources: Record<string, () => Promise<WorkItem[]>> = {
        // Signing up with Google or Microsoft skips the form that asks for a country.
        region: async () => (actor.role !== "ADMIN" || org.regionSetAt ? [] : [{
            id: "region", module: "setup", href: "/organization", due: today,
            title: "Confirm where your organization is", detail: `Now set to ${countryName(org.country, region.locale)}, ${org.currency}`,
            reason: "Holidays, leave and pay follow it",
        }]),
        leave: async () => first(await listApprovals(actor)).map(r => ({
            id: `leave:${r.id}`, module: "timeoff", href: "/leave", due: r.startDate,
            title: `${r.user.name} asked for ${r.typeName}`,
            detail: `${formatDayRange(r.startDate, r.endDate, region)} · ${count(r.duration, "day")}`,
            reason: [until(r.startDate, r.startDate < today ? "Started" : "Starts"), r.available !== null && r.available < r.duration ? "more than they have left" : null, r.alsoAway.length ? `${count(new Set(r.alsoAway.map(a => a.name)).size, "teammate")} away then` : null].filter(Boolean).join(" · "),
            decide: { url: `/api/leave/requests/${r.id}`, approve: { status: "APPROVED" }, reject: { status: "REJECTED" } },
        })),
        corrections: async () => first(await listRegularizations(actor, { waiting: true })).map(r => ({
            id: `correction:${r.id}`, module: "attendance", href: "/attendance", due: null,
            title: `${r.user.name ?? "Someone"} asked to correct their hours`,
            detail: `${{ CLOCK_IN: "Clock-in", CLOCK_OUT: "Clock-out", FULL_DAY: "Full day" }[r.type as string] ?? r.type} · ${formatMoment(r.date, { ...region, timezone: r.timezone }, r.type === "FULL_DAY" ? "date" : "dateTime")}`,
            reason: r.reason ? `“${r.reason.slice(0, 90)}”` : "Counts towards their pay",
            decide: { url: "/api/attendance/requests", approve: { id: r.id, status: "APPROVED" }, reject: { id: r.id, status: "REJECTED" } },
        })),
        covers: async () => (await listCovers(actor)).filter(c => c.can.manage || c.can.respond).map(c => ({
            id: `cover:${c.id}`, module: "swaps", href: "/cover", due: c.startDate,
            title: c.can.respond ? `Can you cover for ${c.member ?? "a teammate"}?` : `Find cover for ${c.member ?? "a teammate"}`,
            detail: `${c.team} · ${formatDayRange(c.startDate, c.endDate, region)}${c.shift ? ` · ${c.shift.name}` : ""}`,
            reason: `${until(c.startDate, c.startDate < today ? "Uncovered since" : "Uncovered from").replace("since on", "since").replace("from on", "from")}${c.can.manage && c.offers.length ? ` · ${count(c.offers.length, "person", "people")} asked` : ""}`,
        })),
        swaps: async () => (await listSwapRequests(actor)).filter(s => s.can.accept || s.can.approve).map(s => ({
            id: `swap:${s.id}`, module: "swaps", href: "/swaps", due: s.rota.startDate < today ? today : s.rota.startDate,
            title: s.can.accept ? `${s.requester.name} wants to swap with you` : `${s.requester.name} and ${s.target.name} want to swap`,
            detail: `${s.rota.team} · ${formatDayRange(s.rota.startDate, s.rota.endDate, region)}`,
            reason: s.can.accept ? "Needs your yes first" : "Both agreed, needs your approval",
        })),
        expenses: async () => {
            if (!has("expenses") || actor.role === "USER") return [];
            const { claims, toReview } = await listExpenseClaims(actor, "review");
            return first({ items: claims, total: toReview }).map(c => ({
            id: `expense:${c.id}`, module: "expenses", href: "/expenses", due: null,
            title: `${c.user.name ?? c.user.email} claimed ${formatMoney(Number(c.amount), c.currency, region)}`,
            detail: `${c.title} · ${nice(c.spentOn)}`, reason: `Waiting since ${nice(c.createdAt)}${c.receiptId ? "" : " · no receipt"}`,
            }));
        },
        invoices: async () => {
            if (!has("payroll")) return [];
            const { invoices, count: total } = await listInvoices(actor, "waiting");
            return first({ items: invoices, total }).map(i => {
                const base = { module: "invoices", href: "/invoices", due: null, detail: `${i.number} · ${formatMoney(Number(i.total), i.currency, region)}` };
                if (i.userId === actor.id) return { ...base, id: `invoice:${i.id}`, title: "Your invoice was sent back", reason: i.decisionNote || "Fix it and send it again" };
                return { ...base, id: `invoice:${i.id}`, title: `Invoice from ${i.user.name ?? i.user.email}`, reason: `Covers ${formatDayRange(i.periodStart, i.periodEnd, region)}` };
            });
        },
        assistant: async () => (await prisma.pendingAction.findMany({ where: { userId: actor.id, usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { expiresAt: "asc" } })).map(a => ({
            id: `pending:${a.id}`, module: "connected", href: `/confirm/${a.id}`, due: today,
            title: (a.summary as { title?: string }).title ?? "Confirm a change", detail: `Prepared by ${a.clientName}`,
            reason: `Nothing happens unless you confirm by ${formatMoment(a.expiresAt, region, "time")}`,
        })),
        onboarding: async () => (!has("onboarding") ? [] : (await myChecklistTasks(actor)).map(t => ({
            id: `checklist:${t.id}`, module: "onboarding", href: "/onboarding", due: t.dueDate ? dayOf(t.dueDate) : null,
            title: t.title, detail: `${t.checklist.kind === "ONBOARDING" ? "Onboarding" : "Leaving"}: ${t.checklist.user.name ?? "a colleague"}`,
            reason: t.dueDate ? until(dayOf(t.dueDate), dayOf(t.dueDate) < today ? "Was due" : "Due") : "No date set",
        }))),
        reviews: async () => (!has("performance") ? [] : (await myReviews(actor)).toWrite.filter(r => r.status === "PENDING" && r.cycle.status === "ACTIVE").map(r => ({
            id: `review:${r.id}`, module: "performance", href: "/performance", due: dayOf(r.cycle.endDate),
            title: r.kind === "SELF" ? "Write your self-review" : `Review ${r.reviewee.name ?? "a colleague"}`, detail: r.cycle.name,
            reason: until(dayOf(r.cycle.endDate), dayOf(r.cycle.endDate) < today ? "Was due" : "Closes"),
        }))),
        documents: async () => (await listDocuments(actor, { scope: "company" })).filter(d => d.requiresAck && !d.acknowledgedAt).map(d => ({
            id: `document:${d.id}`, module: "documents", href: "/documents", due: null, title: `Read and accept “${d.title}”`, detail: "Company policy", reason: `Shared ${nice(d.createdAt)}`,
        })),
        // Someone's own papers go to them and to HR; company ones to HR. Shown from 30 days before.
        expiring: async () => {
            const soon = new Date(`${addDay(today, 30)}T00:00:00Z`);
            const rows = await prisma.document.findMany({ where: { expiresAt: { lte: soon }, ...(isPeopleAdmin(actor) ? { OR: [{ userId: null }, { user: { isActive: true } }] } : { userId: actor.id }) }, select: { id: true, title: true, expiresAt: true, userId: true, user: { select: { name: true } } }, orderBy: { expiresAt: "asc" }, take: 20 });
            return rows.map(d => ({ id: `expiry:${d.id}`, module: "documents", href: "/documents", due: dayOf(d.expiresAt!), title: `Renew “${d.title}”`, detail: !d.userId ? "Company document" : d.userId === actor.id ? "Your document" : `For ${d.user?.name ?? "an employee"}`, reason: until(dayOf(d.expiresAt!), dayOf(d.expiresAt!) < today ? "Expired" : "Expires") }));
        },
        tasks: async () => first(await openTasksOf(actor.id)).map(t => {
            const due = t.dueDate ? dayOf(t.dueDate) : t.priority === "URGENT" ? today : null;
            return { id: `task:${t.id}`, module: "tasks", href: `/tasks?task=${t.id}`, due, title: t.title, detail: `${t.key} · ${t.project.name}`, reason: t.dueDate ? until(due!, due! < today ? "Was due" : "Due") : t.priority === "URGENT" ? "Marked urgent" : t.priority === "HIGH" ? "High priority" : "No date set" };
        }),
    };

    // One broken source must not take the whole page down, but the person is told the list is incomplete.
    const failed: string[] = [];
    const found = await Promise.all(Object.entries(sources).map(async ([name, load]) => {
        try {
            return await load();
        } catch (e) {
            log.error("home.source_failed", e, { source: name });
            failed.push(name);
            return [];
        }
    }));
    const all = rank(found.flat(), today);

    const [week, balances, schedule, requests, profile] = await Promise.all([
        attendanceWeek(actor, null, null),
        getBalances(actor, actor.id),
        mySchedule(actor),
        listLeaveRequests(actor, actor.id, { current: true, endsFrom: new Date(`${today}T00:00:00Z`) }, { limit: MAX_PAGE_SIZE }),
        prisma.employeeProfile.findUnique({ where: { userId: actor.id }, select: { workerType: true } }),
    ]);
    return {
        today,
        timezone: region.timezone,
        contractor: profile?.workerType === WorkerType.CONTRACTOR,
        total: all.length + beyond,
        items: all.slice(0, SHOWN),
        incomplete: failed.length > 0,
        week: { workedMinutes: week.workedMinutes, scheduledMinutes: week.scheduledMinutes, open: week.open, days: week.days.map(d => ({ day: d.day, workedMinutes: d.workedMinutes, scheduledMinutes: d.scheduledMinutes, off: d.off })) },
        balances: balances.map(b => ({ name: b.name, available: b.available - b.pending, total: b.total })),
        schedule,
        leave: requests.items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 4).map(r => ({ id: r.id, name: r.typeName, startDate: dayOf(new Date(r.startDate)), endDate: dayOf(new Date(r.endDate)), duration: r.duration, status: r.status })),
    };
}
