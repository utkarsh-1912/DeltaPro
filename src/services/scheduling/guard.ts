/**
 * Rest and hours guard, and cover ranking. Pure functions: no database, no clock.
 * It only reports; publishing can be set to refuse. Defaults and where they come from are in docs/feature-plan.md.
 */

export type ShiftTimes = { id: string; name: string; startTime: string; endTime: string };
export type Limits = { weeklyHours: number; dailyHours: number; restHours: number; nightsInARow: number; /** First day of the week hours are added up over. 0 = Sunday. */ weekStart?: number };
export const LIMITS: Limits = { weeklyHours: 48, dailyHours: 12, restHours: 11, nightsInARow: 4 };

export type Finding = { code: "WEEKLY_HOURS" | "LONG_DAY" | "SHORT_REST" | "NIGHTS"; day: string; value: number; limit: number };
/** Which shift someone works on a day, or null. */
export type Plan = (day: string) => ShiftTimes | null;

const DAY = 1440;
const dayNumber = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86400000);
export const dayString = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10);
export const addDay = (d: string, n: number) => dayString(dayNumber(d) + n);
export const weekday = (d: string) => (dayNumber(d) + 4) % 7; // 0 = Sunday
export function daysBetween(a: string, b: string): string[] {
    const out: string[] = [];
    for (let n = dayNumber(a); n <= dayNumber(b); n++) out.push(dayString(n));
    return out;
}

const minutes = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
/** Length in minutes. A shift that ends at or before it starts runs past midnight. */
export const shiftMinutes = (s: Pick<ShiftTimes, "startTime" | "endTime">) => ((minutes(s.endTime) - minutes(s.startTime) + DAY - 1) % DAY) + 1;
export const startMinute = (s: Pick<ShiftTimes, "startTime">) => minutes(s.startTime);
/** A night shift is one that is running at 03:00. */
export function isNight(s: Pick<ShiftTimes, "startTime" | "endTime">) {
    const from = minutes(s.startTime);
    const to = from + shiftMinutes(s);
    return (from <= 180 && 180 < to) || (from <= 180 + DAY && 180 + DAY < to);
}

/** Checks one person's plan over the given days. Reports the worst case of each kind. */
export function checkPlan(days: string[], plan: Plan, limits: Limits = LIMITS): Finding[] {
    const worst = new Map<Finding["code"], Finding>();
    const report = (f: Finding, worse: (a: number, b: number) => boolean) => {
        const seen = worst.get(f.code);
        if (!seen || worse(f.value, seen.value)) worst.set(f.code, f);
    };
    const round = (min: number) => Math.round(min / 6) / 10;
    const weeks = new Map<number, { total: number; day: string }>();
    let last: { end: number; day: string } | null = null;
    let nights = 0;
    let previousNight = -10;

    for (const day of days) {
        const s = plan(day);
        if (!s) continue;
        const n = dayNumber(day);
        const len = shiftMinutes(s);
        const start = n * DAY + minutes(s.startTime);
        if (len > limits.dailyHours * 60) report({ code: "LONG_DAY", day, value: round(len), limit: limits.dailyHours }, (a, b) => a > b);
        if (last && start - last.end < limits.restHours * 60) report({ code: "SHORT_REST", day, value: round(Math.max(0, start - last.end)), limit: limits.restHours }, (a, b) => a < b);
        last = { end: start + len, day };

        const week = n - ((weekday(day) - (limits.weekStart ?? 1) + 7) % 7);
        const w = weeks.get(week) ?? { total: 0, day };
        w.total += len;
        weeks.set(week, w);

        nights = isNight(s) ? (previousNight === n - 1 ? nights + 1 : 1) : 0;
        if (isNight(s)) previousNight = n;
        if (nights > limits.nightsInARow) report({ code: "NIGHTS", day, value: nights, limit: limits.nightsInARow }, (a, b) => a > b);
    }
    for (const w of weeks.values()) if (w.total > limits.weeklyHours * 60) report({ code: "WEEKLY_HOURS", day: w.day, value: round(w.total), limit: limits.weeklyHours }, (a, b) => a > b);
    return [...worst.values()];
}

export type RotaPlan = {
    startDate: string;
    endDate: string;
    /** Weekdays everyone works their shift. 0 = Sunday. */
    workDays: number[];
    assignments: Record<string, string | null>;
    weekend: { date: string; memberId: string }[];
    covers: { memberId: string; coveredById: string | null; startDate: string; endDate: string }[];
};

/**
 * The shift a person really works on a day. A rota gives each person one shift for the period,
 * worked on the team's working days, plus any day off they cover. Filled covers override it: the absent
 * person is off, and the stand-in works the absent person's shift instead of their own.
 */
export function planFor(memberId: string, rotas: RotaPlan[], shifts: Map<string, ShiftTimes>): Plan {
    const base = (who: string, day: string) => {
        const r = rotas.find(x => x.startDate <= day && day <= x.endDate);
        const shift = r?.assignments[who] ? shifts.get(r.assignments[who]!) ?? null : null;
        if (!r) return null;
        const works = r.workDays.includes(weekday(day)) || r.weekend.some(w => w.date === day && w.memberId === who);
        return works ? shift : null;
    };
    return day => {
        const covers = rotas.flatMap(r => r.covers).filter(c => c.coveredById && c.startDate <= day && day <= c.endDate);
        if (covers.some(c => c.memberId === memberId)) return null;
        for (const c of covers) if (c.coveredById === memberId) {
            const theirs = base(c.memberId, day);
            if (theirs) return theirs;
        }
        return base(memberId, day);
    };
}

export type Candidate = {
    memberId: string;
    name: string;
    /** OFF: free on those days. MOVE: their own shift can spare them. */
    how: "OFF" | "MOVE";
    fromShift: string | null;
    score: number;
    reasons: string[];
};
export type RuledOut = { memberId: string; name: string; reason: string };

/**
 * Ranks who could step in. Rules people out for leave, short rest, too many hours, or when their
 * own shift would drop below its minimum; then prefers people who are free and have covered least.
 */
export function rankCover(input: {
    absentId: string;
    days: string[]; // days the absent person works
    members: { id: string; name: string }[];
    rotas: RotaPlan[];
    shifts: (ShiftTimes & { minTeam: number; isExtreme?: boolean })[];
    onLeave: (memberId: string, day: string) => boolean;
    recentCovers: Record<string, number>;
    limits?: Limits;
}): { candidates: Candidate[]; ruledOut: RuledOut[] } {
    const limits = input.limits ?? LIMITS;
    const shifts = new Map(input.shifts.map(s => [s.id, s]));
    const absent = planFor(input.absentId, input.rotas, shifts);
    const from = input.days[0], to = input.days.at(-1)!;
    const window = daysBetween(addDay(from, -7), addDay(to, 7));
    const candidates: Candidate[] = [];
    const ruledOut: RuledOut[] = [];
    const plans = new Map(input.members.map(m => [m.id, planFor(m.id, input.rotas, shifts)]));
    const staffed = (shiftId: string, day: string) => input.members.filter(m => m.id !== input.absentId && !input.onLeave(m.id, day) && plans.get(m.id)!(day)?.id === shiftId).length;

    for (const m of input.members) {
        if (m.id === input.absentId) continue;
        const own = plans.get(m.id)!;
        const no = (reason: string) => ruledOut.push({ memberId: m.id, name: m.name, reason });
        if (input.days.some(d => input.onLeave(m.id, d))) { no("On leave"); continue; }
        const same = input.days.find(d => own(d) && own(d)!.id === absent(d)?.id);
        if (same) { no("Already on this shift"); continue; }

        const working = input.days.filter(d => own(d));
        const short = working.map(d => shifts.get(own(d)!.id)!).find((s, i) => staffed(s.id, working[i]) - 1 < s.minTeam);
        if (short) { no(`${short.name} would fall below its minimum`); continue; }

        const swapped: Plan = d => (input.days.includes(d) ? absent(d) : own(d));
        const before = new Set(checkPlan(window, own, limits).map(f => f.code));
        // Only what this cover would cause: an existing problem isn't the stand-in's fault.
        const caused = checkPlan(window, swapped, limits).filter(f => !before.has(f.code));
        const block = caused.find(f => f.code !== "NIGHTS");
        if (block) {
            no(block.code === "SHORT_REST" ? `Only ${block.value} h rest before the next shift` : block.code === "WEEKLY_HOURS" ? `${block.value} h that week` : `${block.value} h in one day`);
            continue;
        }

        const how = working.length ? "MOVE" : "OFF";
        const covers = input.recentCovers[m.id] ?? 0;
        const reasons = [how === "OFF" ? "Free on those days" : `${own(working[0])!.name} can spare them`];
        reasons.push(covers === 0 ? "Hasn't covered recently" : `Covered ${covers} time${covers > 1 ? "s" : ""} in 90 days`);
        if (caused.length) reasons.push("Adds a long run of nights");
        candidates.push({ memberId: m.id, name: m.name, how, fromShift: working.length ? own(working[0])!.name : null, score: Math.max(0, 100 - (how === "MOVE" ? 20 : 0) - Math.min(5, covers) * 12 - (caused.length ? 15 : 0)), reasons });
    }
    candidates.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    return { candidates, ruledOut };
}

export function describeFinding(f: Finding): string {
    switch (f.code) {
        case "WEEKLY_HOURS": return `${f.value} h in a week, over ${f.limit} h`;
        case "LONG_DAY": return `${f.value} h in one day, over ${f.limit} h`;
        case "SHORT_REST": return `${f.value} h rest between shifts, under ${f.limit} h`;
        case "NIGHTS": return `${f.value} nights in a row, over ${f.limit}`;
    }
}
