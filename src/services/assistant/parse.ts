import { addDay, daysBetween, weekday } from "../scheduling/guard";

/** What was meant, not a policy code: each organization names its own leave. */
export type LeaveKind = "PAID" | "SICK" | "UNPAID";
export type Week = { weekStart: number; workDays: number[] };
const DEFAULT_WEEK: Week = { weekStart: 1, workDays: [1, 2, 3, 4, 5] };
const startOfWeek = (day: string, w: Week) => addDay(day, -((weekday(day) - w.weekStart + 7) % 7));

/** What someone wants, with nothing looked up yet. The parser and the AI model both produce this. */
export type Intent =
    | { kind: "balance" }
    | { kind: "my_shifts" }
    | { kind: "on_now" }
    | { kind: "away"; from: string; to: string }
    | { kind: "waiting" }
    | { kind: "request_leave"; type: LeaveKind; from: string; to: string; halfDay: boolean }
    | { kind: "report_absence"; from: string; to: string }
    | { kind: "open"; page: string }
    | { kind: "missing"; need: "dates"; of: "request_leave" | "report_absence" }
    | { kind: "unknown" };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const pad = (n: number) => String(n).padStart(2, "0");
const real = (y: number, m: number, d: number) => {
    const s = `${y}-${pad(m)}-${pad(d)}`;
    return new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s ? s : null;
};

type Found = { index: number; end: number; day: string };

/** Finds dates in the order they appear. A date with no year means the next time it comes round. */
export function findDates(text: string, today: string, week: Week = DEFAULT_WEEK): Found[] {
    const t = text.toLowerCase();
    const out: Found[] = [];
    const add = (m: RegExpMatchArray, day: string | null) => {
        const index = m.index!;
        if (day && !out.some(f => index < f.end && index + m[0].length > f.index)) out.push({ index, end: index + m[0].length, day });
    };
    const year = Number(today.slice(0, 4));
    const upcoming = (m: number, d: number) => {
        const s = real(year, m, d);
        return s && s < today ? real(year + 1, m, d) : s;
    };
    for (const m of t.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) try { add(m, real(+m[1], +m[2], +m[3])); } catch { /* not a date */ }
    const names = `(${MONTHS.join("|")})[a-z]*`;
    // "12 to 14 jan": the first number borrows the month after it.
    for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:to|till|until|-|–)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${names}\\b`, "g"))) {
        const mon = MONTHS.indexOf(m[3]) + 1;
        const a = safe(() => upcoming(mon, +m[1])), b = safe(() => upcoming(mon, +m[2]));
        if (a && b) out.push({ index: m.index!, end: m.index! + 1, day: a }, { index: m.index! + 1, end: m.index! + m[0].length, day: b });
    }
    for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${names}\\b`, "g"))) add(m, safe(() => upcoming(MONTHS.indexOf(m[2]) + 1, +m[1])));
    for (const m of t.matchAll(new RegExp(`\\b${names}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "g"))) add(m, safe(() => upcoming(MONTHS.indexOf(m[1]) + 1, +m[2])));
    for (const m of t.matchAll(/\bday after tomorrow\b/g)) add(m, addDay(today, 2));
    for (const m of t.matchAll(/\btomorrow\b/g)) add(m, addDay(today, 1));
    for (const m of t.matchAll(/\b(today|tonight)\b/g)) add(m, today);
    // "friday" is the next one, today included. "next friday" is the one in the following week.
    for (const m of t.matchAll(new RegExp(`\\b(next\\s+|this\\s+|on\\s+)?(${DAYS.join("|")})\\b`, "g"))) {
        const wd = DAYS.indexOf(m[2]);
        const ahead = (wd - weekday(today) + 7) % 7;
        add(m, m[1]?.startsWith("next") ? addDay(startOfWeek(today, week), 7 + ((wd - week.weekStart + 7) % 7)) : addDay(today, ahead));
    }
    return out.sort((a, b) => a.index - b.index);
}
function safe<T>(fn: () => T): T | null { try { return fn(); } catch { return null; } }

/** One day, "from X to Y", "X for 3 days", "next week" or "this week". */
export function findRange(text: string, today: string, week: Week = DEFAULT_WEEK): { from: string; to: string } | null {
    const t = text.toLowerCase();
    const start = startOfWeek(today, week);
    if (/\bnext week\b/.test(t)) {
        const days = daysBetween(addDay(start, 7), addDay(start, 13)).filter(d => week.workDays.includes(weekday(d)));
        return { from: days[0] ?? addDay(start, 7), to: days.at(-1) ?? addDay(start, 13) };
    }
    if (/\bthis week\b/.test(t)) return { from: today, to: addDay(start, 6) };
    const dates = findDates(text, today, week);
    if (!dates.length) return null;
    const from = dates[0].day;
    const span = t.match(/\bfor (\d{1,2}|a|one|two|three|four|five) (?:working )?days?\b/);
    if (span) {
        const n = Number(span[1]) || ({ a: 1, one: 1, two: 2, three: 3, four: 4, five: 5 } as Record<string, number>)[span[1]] || 1;
        return { from, to: addDay(from, n - 1) };
    }
    const to = dates[1]?.day ?? from;
    // Two dates out of order are not a range we should guess about.
    return to < from ? null : { from, to };
}

const PAGES: [RegExp, string][] = [
    [/\bpay ?(slip|roll)s?\b|\bsalary\b/, "/payroll"], [/\bexpenses?\b|\breimburse/, "/expenses"], [/\binsights?\b|\bfair(ness)?\b/, "/matrix"], [/\bswaps?\b/, "/swaps"],
    [/\bcover\b/, "/cover"], [/\blive\b/, "/live"], [/\brotas?\b|\broster\b|\bschedule\b/, "/rota"], [/\bdirectory\b|\bemployees\b/, "/employees"], [/\battendance\b|\bclock (in|out)\b/, "/attendance"],
    [/\btasks?\b/, "/tasks"], [/\bprojects?\b/, "/projects"], [/\bdocuments?\b|\bpolic(y|ies)\b/, "/documents"], [/\bholidays?\b/, "/holidays"], [/\bsettings?\b|\bpassword\b/, "/settings"], [/\bgoals?\b|\breviews?\b/, "/performance"], [/\bleave\b|\btime off\b/, "/leave"],
];

/** Understands the common ways of asking, with no AI involved. */
export function parseIntent(text: string, today: string, week: Week = DEFAULT_WEEK): Intent {
    const t = ` ${text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim()} `;
    const question = /\?|\b(how|who|what|when|which|is|are|am|do|does|show|list)\b/.test(t);

    if (/\b(open|go to|take me to)\b/.test(t)) {
        const page = PAGES.find(([re]) => re.test(t));
        if (page) return { kind: "open", page: page[1] };
    }
    if (/\bhow (much|many)\b.*\b(leave|time off|holidays?|days off|vacation)\b|\b(leave|time off) balance\b|\bbalance\b.*\bleave\b/.test(t)) return { kind: "balance" };
    if (/\bwho('s| is| are)?\b.*\b(away|off|on leave|on holiday|absent)\b/.test(t)) {
        const r = findRange(t, today, week) ?? { from: today, to: today };
        return { kind: "away", ...r };
    }
    if (/\bwho('s| is| are)?\b.*\b(on shift|working|on now|in now|on duty|late)\b/.test(t)) return { kind: "on_now" };
    if (/\b(waiting (for|on) me|need(s)? my (approval|decision)|to approve|pending approvals?)\b/.test(t)) return { kind: "waiting" };
    if (question && /\b(my|i|am i)\b/.test(t) && /\b(shifts?|rota|roster|schedule|working|weekend)\b/.test(t)) return { kind: "my_shifts" };

    const sick = /\b(sick|ill|unwell|fever|not (feeling )?well|doctor)\b/.test(t);
    const cantWork = /\b(can't|cannot|can not|won't|unable to)\b.*\b(work|come|make it|do my shift|cover)\b|\bcall(ing)? in sick\b|\bfind (me )?cover\b|\bneed cover\b/.test(t);
    const wantsLeave = /\b(leave|time off|day off|days off|vacation|book|take)\b/.test(t) && /\b(leave|off|vacation|holiday)\b/.test(t);
    if (!question || cantWork || /\b(can|could|may) i\b|\bplease\b/.test(t)) {
        if (cantWork) {
            const r = findRange(t, today, week) ?? (/\bcall(ing)? in sick\b/.test(t) ? { from: today, to: today } : null);
            return r ? { kind: "report_absence", ...r } : { kind: "missing", need: "dates", of: "report_absence" };
        }
        if (wantsLeave || (sick && findDates(t, today, week).length)) {
            const r = findRange(t, today, week);
            if (!r) return { kind: "missing", need: "dates", of: "request_leave" };
            const type = /\bunpaid\b/.test(t) ? "UNPAID" : sick ? "SICK" : "PAID";
            return { kind: "request_leave", type, ...r, halfDay: /\bhalf[- ]?day\b/.test(t) && r.from === r.to };
        }
    }
    const page = PAGES.find(([re]) => re.test(t));
    return page && t.trim().split(" ").length <= 3 ? { kind: "open", page: page[1] } : { kind: "unknown" };
}

/** Rejects anything a model returns that isn't a sane request. */
export function sane(i: Intent, today: string): Intent {
    if ("from" in i) {
        const ok = /^\d{4}-\d{2}-\d{2}$/.test(i.from) && /^\d{4}-\d{2}-\d{2}$/.test(i.to) && i.from <= i.to && i.from >= addDay(today, -31) && i.to <= addDay(today, 400);
        if (!ok || daysBetween(i.from, i.to).length > 120) return { kind: "unknown" };
    }
    if (i.kind === "open" && !PAGES.some(p => p[1] === i.page)) return { kind: "unknown" };
    return i;
}
export const PAGE_PATHS = [...new Set(PAGES.map(p => p[1]))];
