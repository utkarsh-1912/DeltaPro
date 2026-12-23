import test from "node:test";
import assert from "node:assert/strict";
import { generateAssignments, weekendRotation, type PastRota } from "@/services/scheduling/engine";

const shifts = [
    { id: "M", name: "Morning", sequence: 1, isExtreme: false, minTeam: 2, maxTeam: 3 },
    { id: "E", name: "Evening", sequence: 2, isExtreme: false, minTeam: 2, maxTeam: 3 },
    { id: "N", name: "Night", sequence: 3, isExtreme: true, minTeam: 1, maxTeam: 2 },
];
const members = [..."abcdefg"].map(id => ({ id, name: id, fixedShiftId: id === "g" ? "M" : null }));

test("rotas follow the rules over 26 periods", () => {
    const history: PastRota[] = [];
    for (let p = 0; p < 26; p++) {
        const startDate = new Date(Date.UTC(2026, 0, 5 + p * 14)).toISOString().slice(0, 10);
        const unavailable = new Set(p % 5 === 3 ? ["b"] : []);
        const input = { members, shifts, history: [...history], unavailable, seed: `t:${startDate}` };
        const { assignments } = generateAssignments(input);
        assert.deepEqual(generateAssignments(input).assignments, assignments, "same input, same rota");
        assert.equal(assignments.g, "M", "fixed shift");
        if (unavailable.size) assert.equal(assignments.b, null, "on leave");
        for (const s of shifts) {
            const n = Object.values(assignments).filter(v => v === s.id).length;
            assert.ok(n >= s.minTeam && n <= s.maxTeam, `${s.name} has ${n}`);
        }
        const prev = history.at(-1)?.assignments ?? {};
        for (const m of members) assert.ok(!(prev[m.id] === "N" && assignments[m.id] === "N"), "no back-to-back nights");
        history.push({ startDate, assignments });
    }
    const nights = members.slice(0, 6).map(m => history.filter(h => h.assignments[m.id] === "N").length);
    assert.ok(Math.max(...nights) - Math.min(...nights) <= 4, `nights spread: ${nights}`);
});

test("too few people is reported, not hidden", () => {
    const r = generateAssignments({ members: members.slice(0, 2), shifts, history: [], unavailable: new Set(), seed: "x" });
    assert.ok(r.warnings.some(w => w.code === "UNDERSTAFFED"));
});

test("weekend cover continues after the last person and skips leave", () => {
    assert.deepEqual(weekendRotation(["1", "2", "3"], ["a", "b", "c"], "b", (m, d) => m === "c" && d === "1").map(x => x.memberId), ["a", "b", "c"]);
});
