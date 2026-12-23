import { LeaveStatus, type Organization } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { log } from "@/lib/log";
import { audit } from "@/lib/activity";
import { HttpError, isManager, type SessionUser } from "@/lib/api";
import { LIMITS, enforce } from "@/server/rate-limit";
import { signToken, verifyToken } from "@/integrations/crypto";
import { createLeaveRequest, getBalances } from "../leave";
import { policiesForUser } from "../leave-policies";
import { regionForUser, workingDaysFor } from "../region";
import { formatDay, localNow } from "@/lib/region";
import { liveFloor } from "../scheduling/live";
import { mySchedule } from "../scheduling/rotas";
import { listSwapRequests } from "../scheduling/swaps";
import { listCovers, reportAbsence } from "../scheduling/cover";
import { daysBetween, weekday } from "../scheduling/guard";
import { PAGE_PATHS, parseIntent, sane, type Intent, type LeaveKind, type Week } from "./parse";

export type Row = { label: string; value: string; color?: string };
export type Reply = {
    text: string;
    rows?: Row[];
    link?: { href: string; label: string };
    /** Something that would change data. Nothing happens until the person confirms with this token. */
    confirm?: { title: string; details: Row[]; button: string; token: string };
};
type Action =
    | { do: "leave"; type: string; from: string; to: string; halfDay: boolean }
    | { do: "absence"; from: string; to: string };
type Signed = { purpose: "assistant"; userId: string; action: Action; exp: number };

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const aiReady = () => !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GOOGLE_GENAI_API_KEY);

/** The person's own policy that best fits what they asked for. */
async function policyFor(userId: string, kind: LeaveKind) {
    const all = await policiesForUser(userId);
    const sick = (p: (typeof all)[number]) => p.code === "SICK" || /\b(sick|medical)\b/i.test(p.name);
    if (kind === "SICK") return all.find(sick);
    if (kind === "UNPAID") return all.find(p => !p.paid);
    const paid = all.filter(p => p.paid && !sick(p));
    return paid.find(p => /vacation|annual|holiday|earned|\bpto\b/i.test(`${p.code} ${p.name}`)) ?? paid.sort((a, b) => b.days - a.days)[0];
}

const HELP: Reply = {
    text: "I didn't get that. Here's what I can do:",
    rows: [
        { label: "Time off", value: "“Take Friday off”, “How much leave do I have?”" },
        { label: "Shifts", value: "“When am I working?”, “I can't work tomorrow”" },
        { label: "Team", value: "“Who's on shift?”, “Who's away next week?”" },
        { label: "Go to", value: "“Open payroll”" },
    ],
};

async function understand(text: string, today: string, week: Week): Promise<Intent> {
    const known = parseIntent(text, today, week);
    if (known.kind !== "unknown" || !aiReady()) return known;
    try {
        const { readRequest } = await import("@/ai/flows/read-request");
        const r = await Promise.race([readRequest(text, today, DAY_NAMES[weekday(today)], PAGE_PATHS), new Promise<null>(res => setTimeout(() => res(null), 8000))]);
        if (!r) return known;
        const from = r.from ?? "", to = r.to ?? r.from ?? "";
        const intent = (r.kind === "request_leave" ? { kind: r.kind, type: r.type ?? "PAID", from, to, halfDay: !!r.halfDay && from === to }
            : r.kind === "report_absence" || r.kind === "away" ? { kind: r.kind, from, to }
            : r.kind === "open" ? { kind: r.kind, page: r.page ?? "" } : { kind: r.kind }) as Intent;
        return sane(intent, today);
    } catch (e) {
        log.error("assistant.model_failed", e);
        return known;
    }
}

/** Answers a question, or describes a change and waits. This function never changes anything. */
export async function ask(actor: SessionUser, org: Organization, text: string): Promise<Reply> {
    await enforce([LIMITS.assistant, actor.id]);
    // "Tomorrow" is the asker's tomorrow, and their weekend, not head office's.
    const here = await regionForUser(actor.id);
    const { day: today } = localNow(here.timezone);
    const i = await understand(text, today, here);
    const nice = (d: string) => formatDay(d, here, "weekday");
    const span = (a: string, b: string) => (a === b ? nice(a) : `${nice(a)} – ${nice(b)}`);
    const propose = (action: Action, title: string, details: Row[], button: string, note = "Check this before I send it:"): Reply =>
        ({ text: note, confirm: { title, details, button, token: signToken({ purpose: "assistant", userId: actor.id, action }, 600) } });

    switch (i.kind) {
        case "balance": {
            const year = Number(today.slice(0, 4));
            const rows = await getBalances(actor, actor.id, year);
            if (!rows.length) return { text: "No leave policy applies to you yet. HR can add one.", link: { href: "/leave", label: "Time off" } };
            return { text: "What you have left this year:", rows: rows.map(b => ({ label: b.name, value: `${b.available} of ${plural(b.total, "day")}` })), link: { href: "/leave", label: "Time off" } };
        }
        case "my_shifts": {
            const s = await mySchedule(actor);
            if (!s.shifts.length) return { text: "You have no published shifts coming up.", link: { href: "/rota", label: "Shift rota" } };
            return {
                text: s.shifts[0].shift ? `You're on ${s.shifts[0].shift.name}, ${s.shifts[0].shift.startTime} to ${s.shifts[0].shift.endTime}.` : "You're off for this rota.",
                rows: [
                    ...s.shifts.slice(0, 4).map(x => ({ label: span(x.startDate, x.endDate), value: x.shift ? `${x.shift.name} · ${x.shift.startTime}–${x.shift.endTime}` : "Off", color: x.shift?.color })),
                    ...s.weekends.slice(0, 3).map(w => ({ label: nice(w.date), value: "Weekend cover" })),
                ],
                link: { href: "/rota", label: "Shift rota" },
            };
        }
        case "on_now": {
            const floor = await liveFloor(actor, org);
            const people = floor.teams.flatMap(t => t.people.map(p => ({ ...p, team: t.name })));
            const on = people.filter(p => p.state === "ON"), late = people.filter(p => p.state === "LATE");
            if (!people.length) return { text: "There's no published rota for today.", link: { href: "/rota", label: "Shift rota" } };
            return {
                text: `${on.length ? `${plural(on.length, "person").replace("persons", "people")} clocked in` : "Nobody is clocked in"}${late.length ? `, ${late.length} late` : ""}.`,
                rows: [...late, ...on].slice(0, 8).map(p => ({ label: p.name, value: `${p.state === "LATE" ? "Late" : p.remote ? "On, remote" : "On"}${p.shift ? ` · ${p.shift.name}` : ""}`, color: p.shift?.color })),
                link: { href: "/live", label: "Live floor" },
            };
        }
        case "away": {
            const rows = await prisma.leaveRequest.findMany({
                where: { status: LeaveStatus.APPROVED, startDate: { lte: new Date(`${i.to}T00:00:00Z`) }, endDate: { gte: new Date(`${i.from}T00:00:00Z`) }, user: { isActive: true } },
                select: { startDate: true, endDate: true, user: { select: { name: true } } }, orderBy: { startDate: "asc" }, take: 12,
            });
            const when = i.from === i.to ? (i.from === today ? "today" : `on ${nice(i.from)}`) : `from ${nice(i.from)} to ${nice(i.to)}`;
            // Names and dates only. The kind of leave is private.
            return { text: rows.length ? `${rows.length === 1 ? "1 person is" : `${rows.length} people are`} away ${when}.` : `Nobody has approved leave ${when}.`, rows: rows.map(r => ({ label: r.user.name ?? "Someone", value: span(r.startDate.toISOString().slice(0, 10), r.endDate.toISOString().slice(0, 10)) })) };
        }
        case "waiting": {
            const [swaps, covers, leave] = await Promise.all([
                listSwapRequests(actor), listCovers(actor),
                isManager(actor) ? prisma.leaveRequest.count({ where: { status: LeaveStatus.PENDING, userId: { not: actor.id }, ...(actor.role === "PM" ? { user: { managerId: actor.id } } : {}) } }) : 0,
            ]);
            const s = swaps.filter(x => x.can.accept || x.can.approve).length, c = covers.filter(x => x.can.manage || x.can.respond).length;
            return { text: s + c + leave ? "Waiting for you:" : "Nothing is waiting for you.", rows: [["Leave requests", leave], ["Swap requests", s], ["Cover", c]].filter(r => r[1]).map(([label, n]) => ({ label: String(label), value: String(n) })), link: { href: "/dashboard", label: "Home" } };
        }
        case "request_leave": {
            const policy = await policyFor(actor.id, i.type);
            if (!policy) return { text: `You have no ${i.type.toLowerCase()} leave policy, so I can't book this. HR can add one.`, link: { href: "/leave", label: "Time off" } };
            const working = await workingDaysFor(actor.id, new Date(`${i.from}T00:00:00Z`), new Date(`${i.to}T00:00:00Z`));
            const days = working && i.halfDay ? 0.5 : working;
            if (days === 0) return { text: `${span(i.from, i.to)} is already a day off for you, so there's nothing to book.` };
            const clash = (await mySchedule(actor)).weekends.filter(w => i.from <= w.date && w.date <= i.to);
            return propose({ do: "leave", type: policy.code, from: i.from, to: i.to, halfDay: i.halfDay }, "Request leave", [
                { label: "Type", value: policy.name },
                { label: "When", value: span(i.from, i.to) },
                { label: "Uses", value: `${days} working day${days === 1 ? "" : "s"}` },
                ...(clash.length ? [{ label: "Heads up", value: `You have weekend cover on ${clash.map(w => nice(w.date)).join(", ")}` }] : []),
            ], "Send request");
        }
        case "report_absence":
            return propose({ do: "absence", from: i.from, to: i.to }, "Ask for cover", [{ label: "You can't work", value: span(i.from, i.to) }, { label: "Next", value: "Your team lead picks who to ask" }], "Tell my team lead", "This doesn't book leave. It asks for someone to take your shift:");
        case "open":
            return { text: "Here you go.", link: { href: i.page, label: `Open ${i.page.slice(1)}` } };
        case "missing":
            return { text: i.of === "request_leave" ? "Which days? Try “take 12 to 14 January off”." : "Which day can't you work? Try “I can't work tomorrow”." };
        default:
            return HELP;
    }
}

/** Runs what the person was shown and agreed to, with their own permissions and every normal check. */
export async function confirmAction(actor: SessionUser, token: string): Promise<Reply> {
    const signed = verifyToken<Signed>(token);
    if (!signed || signed.purpose !== "assistant") throw new HttpError(400, "That took too long to confirm. Ask again.");
    if (signed.userId !== actor.id) throw new HttpError(403, "This was prepared for someone else.");
    const a = signed.action;
    if (a.do === "leave") {
        const r = await createLeaveRequest(actor, { type: a.type, startDate: a.from, endDate: a.to, isHalfDay: a.halfDay });
        await audit(prisma, actor.id, "assistant.leave_requested", "LeaveRequest", r.id);
        return { text: "Sent. Your manager has been told.", link: { href: "/leave", label: "See the request" } };
    }
    const c = await reportAbsence(actor, { startDate: a.from, endDate: a.to });
    await audit(prisma, actor.id, "assistant.absence_reported", "ShiftCover", c.id);
    return { text: `Done. Your team lead can now find cover for ${daysBetween(a.from, a.to).length === 1 ? "that day" : "those days"}.`, link: { href: "/cover", label: "See the request" } };
}
