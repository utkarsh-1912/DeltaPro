import test from "node:test";
import assert from "node:assert/strict";
import { LIMITS, checkPlan, daysBetween, isNight, planFor, rankCover, shiftMinutes, weekday, type RotaPlan } from "@/services/scheduling/guard";
import { stateNow } from "@/services/scheduling/live";
import { findRange, parseIntent, sane } from "@/services/assistant/parse";

const S = (id: string, startTime: string, endTime: string, minTeam = 1) => ({ id, name: id, startTime, endTime, minTeam });
const M = S("Morning", "06:00", "14:00", 2), E = S("Evening", "14:00", "22:00"), N = S("Night", "22:00", "06:00");
const shifts = [M, E, N];
const rota = (over: Partial<RotaPlan> = {}): RotaPlan => ({ startDate: "2027-01-04", endDate: "2027-01-17", workDays: [1, 2, 3, 4, 5], assignments: { a: "Morning", b: "Morning", c: "Morning", d: "Evening", e: "Night", f: null }, weekend: [], covers: [], ...over });
const codes = (days: string[], plan: any) => checkPlan(days, plan).map(f => f.code).sort();

test("shift lengths and nights", () => {
    assert.equal(shiftMinutes(N), 480);
    assert.equal(shiftMinutes(S("x", "09:00", "09:00")), 1440);
    assert.deepEqual([M, E, N].map(isNight), [false, false, true]);
    assert.equal(isNight(S("x", "02:00", "10:00")), true);
    assert.equal(weekday("2027-01-04"), 1);
});

test("the guard finds short rest, long weeks, long days and night runs", () => {
    const week = daysBetween("2027-01-04", "2027-01-10");
    assert.deepEqual(codes(week, (d: string) => (weekday(d) % 6 ? M : null)), []);
    assert.deepEqual(codes(week, (d: string) => (d === "2027-01-04" ? E : d === "2027-01-05" ? M : null)), ["SHORT_REST"]); // 22:00 to 06:00
    assert.deepEqual(codes(week, () => S("ten", "08:00", "18:00")), ["WEEKLY_HOURS"]);
    assert.deepEqual(codes(week.slice(0, 1), () => S("long", "07:00", "20:00")), ["LONG_DAY"]);
    assert.deepEqual(codes(week, (d: string) => (weekday(d) % 6 ? N : null)), ["NIGHTS"]);
    // Exactly at a limit is allowed.
    assert.deepEqual(codes(week.slice(0, 2), (d: string) => (d === "2027-01-04" ? S("a", "08:00", "20:00") : S("b", "07:00", "15:00"))), []);
});

test("a filled cover moves the work to the stand-in", () => {
    const r = [rota({ covers: [{ memberId: "e", coveredById: "f", startDate: "2027-01-05", endDate: "2027-01-06" }] })];
    const by = new Map(shifts.map(s => [s.id, s]));
    assert.equal(planFor("e", r, by)("2027-01-05"), null);
    assert.equal(planFor("f", r, by)("2027-01-05")?.id, "Night");
    assert.equal(planFor("f", r, by)("2027-01-07"), null);
    assert.equal(planFor("a", r, by)("2027-01-09"), null); // Saturday, not on weekend cover
});

test("cover ranking respects leave, minimum staffing and rest", () => {
    const members = [..."abcdef"].map(id => ({ id, name: id.toUpperCase() }));
    const base = { absentId: "e", days: ["2027-01-05"], members, rotas: [rota()], shifts, recentCovers: {}, onLeave: () => false };
    const r = rankCover(base);
    assert.equal(r.candidates[0].memberId, "f", "the person who is free comes first");
    assert.equal(r.candidates[0].how, "OFF");
    // Morning has 3 and needs 2, but covering a night then starting at 06:00 leaves no rest.
    assert.ok(r.ruledOut.filter(x => ["a", "b", "c"].includes(x.memberId)).every(x => /rest/.test(x.reason)));
    assert.match(r.ruledOut.find(x => x.memberId === "d")!.reason, /minimum/);

    const evening = rankCover({ ...base, absentId: "d", onLeave: m => m === "f", recentCovers: { a: 2 } });
    assert.match(evening.ruledOut.find(x => x.memberId === "f")!.reason, /leave/);
    // Monday 06-14, Tuesday 14-22, Wednesday 06:00 is only 8 hours later.
    assert.equal(evening.candidates.length, 0);
    const friday = rankCover({ ...base, absentId: "d", days: ["2027-01-08"], onLeave: m => m === "f", recentCovers: { a: 2 } });
    assert.deepEqual(friday.candidates.map(c => c.memberId), ["b", "c", "a"], "those who covered least first");
    assert.ok(!friday.candidates.some(c => c.memberId === "d"));
});

test("live state, including shifts past midnight", () => {
    const day = { start: 360, length: 480 }, night = { start: 1320, length: 480 };
    const at = (minute: number, o: object = {}) => stateNow({ minute, today: day, yesterday: null, clockedIn: false, loggedToday: false, away: false, ...o });
    assert.equal(at(300), "DUE"); assert.equal(at(370), "DUE"); assert.equal(at(376), "LATE"); assert.equal(at(900), "DONE");
    assert.equal(at(376, { clockedIn: true }), "ON"); assert.equal(at(376, { away: true }), "AWAY"); assert.equal(at(376, { today: null }), "OFF");
    assert.equal(at(120, { today: night, yesterday: night }), "LATE"); // 02:00, still last night's shift
    assert.equal(at(120, { today: night, yesterday: night, clockedIn: true }), "ON");
    assert.equal(at(400, { today: night, yesterday: night }), "DUE"); // 06:40, last night's is over
});

const TODAY = "2026-12-23"; // a Wednesday
test("dates in plain words", () => {
    const r = (t: string) => { const x = findRange(t, TODAY); return x && (x.from === x.to ? x.from : `${x.from}..${x.to}`); };
    assert.equal(r("tomorrow"), "2026-12-24");
    assert.equal(r("friday"), "2026-12-25");
    assert.equal(r("wednesday"), "2026-12-23");
    assert.equal(r("next friday"), "2027-01-01");
    assert.equal(r("next week"), "2026-12-28..2027-01-01");
    assert.equal(r("12 to 14 jan"), "2027-01-12..2027-01-14");
    assert.equal(r("from jan 12 until january 14th"), "2027-01-12..2027-01-14");
    assert.equal(r("tomorrow for 3 days"), "2026-12-24..2026-12-26");
    assert.equal(r("2027-02-30"), null);
    assert.equal(r("31 feb"), null);
    assert.equal(r("from 14 jan to 12 jan"), null, "backwards ranges aren't guessed");
    assert.equal(r("sometime"), null);
});

test("requests in plain words", () => {
    const k = (t: string) => parseIntent(t, TODAY);
    assert.deepEqual(k("How much leave do I have left?"), { kind: "balance" });
    assert.deepEqual(k("take friday off"), { kind: "request_leave", type: "PAID", from: "2026-12-25", to: "2026-12-25", halfDay: false });
    assert.deepEqual(k("I'm sick today, please book sick leave"), { kind: "request_leave", type: "SICK", from: TODAY, to: TODAY, halfDay: false });
    assert.deepEqual(k("half day off tomorrow"), { kind: "request_leave", type: "PAID", from: "2026-12-24", to: "2026-12-24", halfDay: true });
    assert.deepEqual(k("I can’t work tomorrow"), { kind: "report_absence", from: "2026-12-24", to: "2026-12-24" });
    assert.equal(k("calling in sick").kind, "report_absence");
    assert.equal(k("I want leave").kind, "missing");
    assert.equal(k("who's on shift?").kind, "on_now");
    assert.deepEqual(k("who is off next week"), { kind: "away", from: "2026-12-28", to: "2027-01-01" });
    assert.equal(k("when am I working?").kind, "my_shifts");
    assert.deepEqual(k("open payroll"), { kind: "open", page: "/payroll" });
    assert.equal(k("write me a poem about the sea").kind, "unknown");
    // Questions about leave must never turn into a request.
    for (const q of ["is anyone taking leave on friday?", "how do I take leave on friday?", "did Priya take friday off?"]) assert.notEqual(k(q).kind, "request_leave", q);
});

test("nonsense from the model is dropped", () => {
    assert.equal(sane({ kind: "request_leave", type: "PAID", from: "", to: "", halfDay: false }, TODAY).kind, "unknown");
    assert.equal(sane({ kind: "away", from: "2027-01-05", to: "2027-01-01" }, TODAY).kind, "unknown");
    assert.equal(sane({ kind: "open", page: "https://evil.example" }, TODAY).kind, "unknown");
    assert.equal(sane({ kind: "away", from: "2027-01-01", to: "2027-01-05" }, TODAY).kind, "away");
});

test("a Sunday-to-Thursday team is off on Friday and Saturday, and hours add up over its own week", () => {
    const by = new Map(shifts.map(s => [s.id, s]));
    const r = [rota({ workDays: [0, 1, 2, 3, 4], weekend: [{ date: "2027-01-08", memberId: "a" }] })];
    const p = planFor("b", r, by);
    assert.equal(p("2027-01-08"), null); // Friday
    assert.equal(p("2027-01-10")?.id, "Morning"); // Sunday
    assert.equal(planFor("a", r, by)("2027-01-08")?.id, "Morning"); // covers the Friday
    const next = findRange("next week", "2026-12-23", { weekStart: 0, workDays: [0, 1, 2, 3, 4] });
    assert.deepEqual(next, { from: "2026-12-27", to: "2026-12-31" });
});

test("the week hours are counted over starts where the organization says", () => {
    const twelve = { id: "L", name: "Long", startTime: "08:00", endTime: "20:00" };
    // Saturday to Tuesday, 48 h. One week when it starts on Saturday, two when it starts on Monday.
    const days = ["2027-01-09", "2027-01-10", "2027-01-11", "2027-01-12"];
    const codes = (weekStart: number) => checkPlan(days, () => twelve, { ...LIMITS, weeklyHours: 40, weekStart }).map(f => f.code);
    assert.ok(codes(6).includes("WEEKLY_HOURS"));
    assert.ok(!codes(1).includes("WEEKLY_HOURS"));
});
