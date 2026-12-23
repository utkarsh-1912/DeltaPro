import { localNow } from "@/lib/region";

/**
 * Shared working hours across timezones. Pure: no clock. Every step asks Intl what each person's
 * clock shows at that instant, so half-hour offsets and daylight saving changes need no special case.
 */

export type Worker = { id: string; timezone: string; workDays: number[]; start: number; length: number };

const STEP = 15; // minutes; every timezone offset in use is a multiple of 15
const STEP_MS = STEP * 60000;
export const DAY_START = 9 * 60;

/** Usual hours, assuming a 09:00 start: only the length of someone's day is on record. `length` is in minutes. */
export const usualHours = (p: { workDays: number[]; weeklyHours: number }) => ({ start: DAY_START, length: p.workDays.length ? Math.min(1440, Math.round((p.weeklyHours * 60) / p.workDays.length)) : 0 });

/** Whether someone is at work at an instant. Hours that run past midnight belong to the day they began. */
export function worksAt(w: Worker, at: number): boolean {
  const { day, minute } = localNow(w.timezone, new Date(at));
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  const end = w.start + w.length;
  if (w.workDays.includes(weekday) && minute >= w.start && minute < end) return true;
  return w.workDays.includes((weekday + 6) % 7) && minute + 1440 < end;
}

/** Instants, 15 minutes apart, that make up a calendar day in a timezone: 23 or 25 hours when the clocks change. */
export function daySlots(day: string, timezone: string): number[] {
  const noon = Date.parse(`${day}T12:00:00Z`);
  const slots: number[] = [];
  for (let at = noon - 27 * 3600000; at <= noon + 27 * 3600000; at += STEP_MS) if (localNow(timezone, new Date(at)).day === day) slots.push(at);
  return slots;
}

export type Span = { from: number; to: number };

/** Runs of true, as instants. */
function spans(slots: number[], on: boolean[]): Span[] {
  const out: Span[] = [];
  slots.forEach((at, i) => {
    if (!on[i]) return;
    if (i > 0 && on[i - 1]) out[out.length - 1].to = at + STEP_MS;
    else out.push({ from: at, to: at + STEP_MS });
  });
  return out;
}

/** Everyone's working hours during one day of the viewer's calendar, and the hours all of them share. */
export function overlap(people: Worker[], day: string, viewerTimezone: string) {
  const slots = daySlots(day, viewerTimezone);
  const working = people.map(p => slots.map(at => worksAt(p, at)));
  const shared = slots.map((_, i) => people.length > 0 && working.every(row => row[i]));
  return {
    from: slots[0],
    to: slots[slots.length - 1] + STEP_MS,
    people: people.map((p, i) => ({ id: p.id, spans: spans(slots, working[i]) })),
    shared: spans(slots, shared),
    sharedMinutes: shared.filter(Boolean).length * STEP,
  };
}
