/**
 * Rota engine. Pure functions only: no database, no clock, no randomness that cannot be
 * replayed. Given the same inputs and seed it always returns the same rota, so a preview
 * and the rota that gets saved are identical.
 *
 * Rules (also shown to people in the UI and given to the AI explainer):
 *  1. Members with a fixed shift always get that shift.
 *  2. Everyone else moves forward through the shifts in sequence order.
 *  3. Nobody works an extreme shift two periods in a row.
 *  4. A member stays on an extreme shift at most 1 period and on a normal shift at most 2.
 *  5. Every shift is filled to its minimum first, then up to its maximum.
 *  6. Members unavailable at the start of the period are not assigned.
 *  7. Ties go to whoever has worked that shift least recently-and-often (fairness).
 */

export type EngineShift = { id: string; name: string; sequence: number; isExtreme: boolean; minTeam: number; maxTeam: number };
export type EngineMember = { id: string; name: string; fixedShiftId?: string | null };
export type Assignments = Record<string, string | null>;
export type Streak = { shiftId: string | null; count: number };
export type PastRota = { startDate: string; assignments: Assignments };

export type RotaWarning =
    | { code: "UNDERSTAFFED"; shiftId: string; shiftName: string; assigned: number; required: number }
    | { code: "OVERSTAFFED"; shiftId: string; shiftName: string; assigned: number; max: number }
    | { code: "UNASSIGNED"; memberId: string; memberName: string }
    | { code: "EXTREME_BACK_TO_BACK"; memberId: string; memberName: string; shiftName: string }
    | { code: "ON_LEAVE"; memberId: string; memberName: string };

export const RULES = [
    "Members with a fixed shift always get that shift.",
    "Everyone else moves forward through the shifts in sequence order.",
    "Nobody works an extreme shift two periods in a row.",
    "A member stays on an extreme shift at most 1 period and on a normal shift at most 2 periods in a row.",
    "Every shift is filled to its minimum first, then up to its maximum.",
    "Members on leave at the start of the period are not assigned.",
    "Ties go to whoever has worked that shift least often recently.",
];

export const MAX_STREAK = { extreme: 1, normal: 2 } as const;

/** Small seeded PRNG (mulberry32) so generation is reproducible. */
export function seededRandom(seed: string) {
    let h = 1779033703 ^ seed.length;
    for (let i = 0; i < seed.length; i++) {
        h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
        h = (h << 13) | (h >>> 19);
    }
    let a = h >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Each member's current shift and how many consecutive periods they have been on it. */
export function computeStreaks(memberIds: string[], history: PastRota[]): Record<string, Streak> {
    const sorted = [...history].sort((a, b) => a.startDate.localeCompare(b.startDate));
    const out: Record<string, Streak> = {};
    for (const id of memberIds) {
        let shiftId: string | null = null;
        let count = 0;
        for (let i = sorted.length - 1; i >= 0; i--) {
            const s = sorted[i].assignments[id] ?? null;
            if (i === sorted.length - 1) {
                if (!s) break;
                shiftId = s;
                count = 1;
            } else if (s === shiftId) count++;
            else break;
        }
        out[id] = { shiftId, count };
    }
    return out;
}

/** How often each member worked each shift in the given history (for tie-breaks and insights). */
export function shiftCounts(history: PastRota[]): Record<string, Record<string, number>> {
    const out: Record<string, Record<string, number>> = {};
    for (const r of history) {
        for (const [memberId, shiftId] of Object.entries(r.assignments)) {
            if (!shiftId) continue;
            out[memberId] ??= {};
            out[memberId][shiftId] = (out[memberId][shiftId] ?? 0) + 1;
        }
    }
    return out;
}

const nextInSequence = (sorted: EngineShift[], currentId: string | null) => {
    const i = sorted.findIndex(s => s.id === currentId);
    return i === -1 ? 0 : (i + 1) % sorted.length;
};

/** Shifts in the order this member should prefer them, plus whether they must leave their current one. */
function preferences(sorted: EngineShift[], streak: Streak | undefined) {
    const current = streak?.shiftId ? sorted.find(s => s.id === streak.shiftId) : undefined;
    const mustRotate = !!current && streak!.count >= (current.isExtreme ? MAX_STREAK.extreme : MAX_STREAK.normal);
    const start = nextInSequence(sorted, current?.id ?? null);
    const forward = sorted.map((_, k) => sorted[(start + k) % sorted.length]);
    let order = forward;
    if (current && !mustRotate) order = [forward[0], current, ...forward.slice(1).filter(s => s.id !== current.id)];
    if (current && mustRotate) order = forward.filter(s => s.id !== current.id).concat(sorted.length === 1 ? [current] : []);
    // Rule 3: never two extreme periods in a row unless nothing else exists.
    const allowed = order.filter(s => !(current?.isExtreme && s.isExtreme));
    return { order: allowed.length ? allowed : order, current, forcedExtreme: allowed.length === 0 && !!current?.isExtreme };
}

export type GenerateInput = {
    members: EngineMember[];
    shifts: EngineShift[];
    history: PastRota[];
    unavailable: Set<string>;
    seed: string;
};

export type GenerateResult = { assignments: Assignments; warnings: RotaWarning[] };

export function generateAssignments({ members, shifts, history, unavailable, seed }: GenerateInput): GenerateResult {
    const sorted = [...shifts].sort((a, b) => a.sequence - b.sequence);
    const byId = new Map(sorted.map(s => [s.id, s]));
    const assignments: Assignments = {};
    const warnings: RotaWarning[] = [];
    const count: Record<string, number> = Object.fromEntries(sorted.map(s => [s.id, 0]));
    if (sorted.length === 0) return { assignments: Object.fromEntries(members.map(m => [m.id, null])), warnings };

    const streaks = computeStreaks(members.map(m => m.id), history);
    const recent = shiftCounts(history.slice(-6));
    const rand = seededRandom(seed);
    const jitter = new Map(members.map(m => [m.id, rand()]));

    // Rule 6 and rule 1.
    const flexible: EngineMember[] = [];
    for (const m of members) {
        if (unavailable.has(m.id)) {
            assignments[m.id] = null;
            warnings.push({ code: "ON_LEAVE", memberId: m.id, memberName: m.name });
        } else if (m.fixedShiftId && byId.has(m.fixedShiftId)) {
            assignments[m.id] = m.fixedShiftId;
            count[m.fixedShiftId]++;
        } else flexible.push(m);
    }

    const prefs = new Map(flexible.map(m => [m.id, preferences(sorted, streaks[m.id])]));
    const rank = (memberId: string, shiftId: string) => {
        const i = prefs.get(memberId)!.order.findIndex(s => s.id === shiftId);
        return i === -1 ? Number.POSITIVE_INFINITY : i;
    };
    // Lower is better: preference rank, then fewer recent periods on this shift, then seeded jitter.
    const score = (memberId: string, shiftId: string) => rank(memberId, shiftId) * 100 + (recent[memberId]?.[shiftId] ?? 0) * 10 + jitter.get(memberId)!;
    const unassigned = () => flexible.filter(m => assignments[m.id] === undefined);

    // Rule 5, pass 1: bring every shift up to its minimum, choosing who prefers it most.
    let progress = true;
    while (progress) {
        progress = false;
        for (const shift of sorted) {
            if (count[shift.id] >= shift.minTeam) continue;
            const pick = unassigned()
                .filter(m => rank(m.id, shift.id) !== Number.POSITIVE_INFINITY)
                .sort((a, b) => score(a.id, shift.id) - score(b.id, shift.id))[0];
            if (!pick) continue;
            assignments[pick.id] = shift.id;
            count[shift.id]++;
            progress = true;
        }
    }

    // Pass 2: everyone left takes their best shift that still has room.
    for (const m of unassigned().sort((a, b) => jitter.get(a.id)! - jitter.get(b.id)!)) {
        const choice = prefs.get(m.id)!.order.find(s => count[s.id] < s.maxTeam);
        if (choice) {
            assignments[m.id] = choice.id;
            count[choice.id]++;
        }
    }

    // Pass 3: nothing allowed has room. Use any shift with room, even if it breaks rule 3.
    for (const m of unassigned()) {
        const any = sorted.find(s => count[s.id] < s.maxTeam);
        if (any) {
            assignments[m.id] = any.id;
            count[any.id]++;
        } else {
            assignments[m.id] = null;
            warnings.push({ code: "UNASSIGNED", memberId: m.id, memberName: m.name });
        }
    }

    warnings.push(...coverageWarnings(assignments, sorted));
    for (const m of flexible) {
        const s = assignments[m.id];
        const prev = streaks[m.id]?.shiftId ? byId.get(streaks[m.id].shiftId!) : undefined;
        if (s && prev?.isExtreme && byId.get(s)?.isExtreme) {
            warnings.push({ code: "EXTREME_BACK_TO_BACK", memberId: m.id, memberName: m.name, shiftName: byId.get(s)!.name });
        }
    }
    return { assignments, warnings };
}

/** Understaffed and overstaffed shifts for a set of assignments. Used after every manual edit too. */
export function coverageWarnings(assignments: Assignments, shifts: EngineShift[]): RotaWarning[] {
    const out: RotaWarning[] = [];
    for (const s of shifts) {
        const n = Object.values(assignments).filter(v => v === s.id).length;
        if (n < s.minTeam) out.push({ code: "UNDERSTAFFED", shiftId: s.id, shiftName: s.name, assigned: n, required: s.minTeam });
        if (n > s.maxTeam) out.push({ code: "OVERSTAFFED", shiftId: s.id, shiftName: s.name, assigned: n, max: s.maxTeam });
    }
    return out;
}

/**
 * Weekend cover: one person per cover day, round-robin over flexible members, continuing from
 * whoever covered the team's last weekend so the rotation never restarts.
 */
export function weekendRotation(dates: string[], memberIds: string[], lastMemberId: string | null, unavailableOn: (memberId: string, date: string) => boolean = () => false) {
    if (memberIds.length === 0) return [];
    let i = lastMemberId ? memberIds.indexOf(lastMemberId) : -1;
    return dates.map(date => {
        for (let tries = 0; tries < memberIds.length; tries++) {
            i = (i + 1) % memberIds.length;
            if (!unavailableOn(memberIds[i], date)) return { date, memberId: memberIds[i] };
        }
        i = (i + 1) % memberIds.length;
        return { date, memberId: memberIds[i] };
    });
}

export function describeWarning(w: RotaWarning): string {
    switch (w.code) {
        case "UNDERSTAFFED": return `${w.shiftName} has ${w.assigned} of the ${w.required} people it needs.`;
        case "OVERSTAFFED": return `${w.shiftName} has ${w.assigned} people, over its maximum of ${w.max}.`;
        case "UNASSIGNED": return `${w.memberName} could not be placed: every shift is full.`;
        case "EXTREME_BACK_TO_BACK": return `${w.memberName} is on ${w.shiftName} after an extreme shift last period.`;
        case "ON_LEAVE": return `${w.memberName} is on leave and not assigned.`;
    }
}
