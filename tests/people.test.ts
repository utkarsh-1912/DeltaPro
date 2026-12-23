import test from "node:test";
import assert from "node:assert/strict";
import { dbTest, makeOrg, run, status } from "./helpers";
import { daySlots, overlap, usualHours, worksAt, type Worker } from "@/components/people/overlap";

const WEEK = [1, 2, 3, 4, 5];
const nine = (id: string, timezone: string, workDays = WEEK): Worker => ({ id, timezone, workDays, start: 540, length: 480 });
const iso = (s: { from: number; to: number }[]) => s.map(x => [new Date(x.from).toISOString().slice(0, 16), new Date(x.to).toISOString().slice(0, 16)]);

test("shared hours follow daylight saving, not a fixed offset", () => {
    const pair = [nine("ny", "America/New_York"), nine("ldn", "Europe/London")];
    assert.equal(overlap(pair, "2027-01-12", "Europe/London").sharedMinutes, 180);
    // The US has changed its clocks by 16 March, the UK has not.
    assert.equal(overlap(pair, "2027-03-16", "Europe/London").sharedMinutes, 240);
});

test("half-hour and 45-minute offsets", () => {
    assert.equal(overlap([nine("a", "Europe/London"), nine("b", "Asia/Kolkata")], "2027-01-12", "Europe/London").sharedMinutes, 150);
    assert.equal(overlap([nine("a", "Europe/London"), nine("b", "Asia/Kathmandu")], "2027-01-12", "Europe/London").sharedMinutes, 135);
});

test("someone else's working day can cross the viewer's midnight", () => {
    const o = overlap([nine("tokyo", "Asia/Tokyo"), nine("la", "America/Los_Angeles")], "2027-01-12", "Asia/Tokyo");
    assert.deepEqual(iso(o.people[1].spans), [["2027-01-11T17:00", "2027-01-12T01:00"]]);
    assert.deepEqual(iso(o.shared), [["2027-01-12T00:00", "2027-01-12T01:00"]]);
});

test("hours past midnight belong to the day they began", () => {
    const night: Worker = { id: "n", timezone: "UTC", workDays: [5], start: 22 * 60, length: 480 };
    const at = (s: string) => worksAt(night, Date.parse(s));
    assert.equal(at("2027-01-15T23:00:00Z"), true);
    assert.equal(at("2027-01-16T05:59:00Z"), true);
    assert.equal(at("2027-01-16T06:00:00Z"), false);
    assert.equal(at("2027-01-15T05:00:00Z"), false);
    assert.equal(at("2027-01-16T23:00:00Z"), false);
});

test("days with a clock change have 23 or 25 hours, and different weekends share nothing", () => {
    assert.equal(daySlots("2027-01-12", "Asia/Kolkata").length, 96);
    assert.equal(daySlots("2027-03-14", "America/New_York").length, 92);
    assert.equal(daySlots("2027-11-07", "America/New_York").length, 100);
    assert.equal(overlap([nine("cairo", "Africa/Cairo", [0, 1, 2, 3, 4]), nine("ldn", "Europe/London")], "2027-01-15", "Europe/London").sharedMinutes, 0);
    assert.deepEqual(usualHours({ workDays: WEEK, weeklyHours: 35 }), { start: 540, length: 420 });
});

test("people, access and privacy", dbTest, async t => {
    const { prisma, rootPrisma: root } = await import("@/lib/prisma");
    const U = await import("@/services/users");
    const V = await import("@/services/privacy");
    const a = await makeOrg("people", { ada: { role: "ADMIN" }, hana: { role: "HR" }, lead: { role: "PM" }, ann: { manager: "lead" }, bob: {} });
    const b = await makeOrg("people2");
    const { admin, ada, hana, lead, ann, bob } = a.users;
    const place = (name: string) => prisma.location.create({ data: { name, country: "KE", timezone: "Africa/Nairobi", currency: "KES", workDays: WEEK } });
    const theirs = await b.inOrg(async () => await place("Nairobi"));

    await t.test("a location must belong to the organization and a timezone must exist", () => a.inOrg(async () => {
        await assert.rejects(U.updateEmployee(hana, ann.id, { locationId: theirs.id }), status(400));
        await assert.rejects(U.createEmployee(hana, { email: `new@people-${run}.example`, locationId: theirs.id }), status(400));
        await assert.rejects(U.updateEmployee(hana, ann.id, { timezone: "Mars/Olympus" }), status(400));
        const mine = await place("Nairobi");
        await U.updateEmployee(hana, ann.id, { locationId: mine.id, workerType: "CONTRACTOR", emergencyContact: "Wanjiru, 0700", department: "Design" });
        let row = (await U.listEmployees(bob)).items.find(p => p.id === ann.id)!;
        assert.deepEqual([row.country, row.timezone, row.profile!.workerType], ["KE", "Africa/Nairobi", "CONTRACTOR"]);
        await U.updateEmployee(hana, ann.id, { timezone: "Asia/Tokyo", department: null });
        row = (await U.listEmployees(bob)).items.find(p => p.id === ann.id)!;
        assert.deepEqual([row.timezone, row.profile!.department], ["Asia/Tokyo", null], "null clears a value");
    }));

    await t.test("private details reach only the person, their manager and HR", () => a.inOrg(async () => {
        for (const viewer of [ann, lead, hana]) {
            const p = await U.getEmployee(viewer, ann.id);
            assert.equal(p.emergencyContact, "Wanjiru, 0700");
            assert.equal(p.can.seePrivate, true);
        }
        const seen = await U.getEmployee(bob, ann.id);
        assert.deepEqual(seen.can, { seePrivate: false, seePay: false });
        assert.ok(!/Wanjiru|passwordHash|dateOfJoining/.test(JSON.stringify([seen, await U.listEmployees(bob)])));
        assert.equal((await U.getEmployee(lead, ann.id)).can.seePay, false, "a manager doesn't see pay");
    }));

    await t.test("roles, and the last admin", () => a.inOrg(async () => {
        await assert.rejects(U.updateEmployee(hana, bob.id, { role: "PM" }), status(403));
        await assert.rejects(U.createEmployee(hana, { email: `boss@people-${run}.example`, role: "ADMIN" }), status(403));
        await assert.rejects(U.updateEmployee(admin, admin.id, { status: "TERMINATED" }), status(409));
        const r = await Promise.allSettled([U.updateEmployee(admin, ada.id, { role: "USER" }), U.updateEmployee(ada, admin.id, { role: "USER" })]);
        assert.equal(r.filter(x => x.status === "fulfilled").length, 1, "two admins can't remove each other");
        const last = await prisma.user.findFirstOrThrow({ where: { role: "ADMIN", isActive: true } });
        await assert.rejects(U.updateEmployee(hana, last.id, { isActive: false }), status(409));
        await prisma.user.update({ where: { id: admin.id }, data: { role: "ADMIN" } });
    }));

    await t.test("export names identifiers without showing them; erase keeps pay records and cuts off apps", () => a.inOrg(async () => {
        await prisma.salaryStructure.create({ data: { userId: ann.id, country: "IN", currency: "INR", annualAmount: 1000, identifiers: { pan: "f1.sealed-pan", bankAccount: "f1.sealed-bank" } } });
        const invoice = { userId: ann.id, periodStart: new Date(), periodEnd: new Date(), currency: "KES", lines: [], total: 10, note: "Call me at home" };
        await prisma.contractorInvoice.create({ data: { ...invoice, number: "1", status: "PAID" } });
        await prisma.contractorInvoice.create({ data: { ...invoice, number: "2" } });
        await prisma.oAuthGrant.create({ data: { userId: ann.id, clientId: "c", clientName: "Notes app", scopes: ["read"], resource: "r", tokens: { create: { hash: `secret-hash-${run}`, kind: "REFRESH", scopes: ["read"], familyId: "f", expiresAt: new Date(Date.now() + 60000) } } } });
        await prisma.pendingAction.create({ data: { userId: ann.id, clientId: "c", clientName: "Notes app", kind: "leave", payload: {}, summary: {}, expiresAt: new Date() } });

        await assert.rejects(V.exportPersonalData(bob, ann.id), status(403));
        const out = await V.exportPersonalData(ann, ann.id);
        assert.deepEqual(out.salaryStructure && [...out.salaryStructure.identifiersHeld].sort(), ["bankAccount", "pan"]);
        assert.deepEqual([out.invoices.length, out.apiGrants.length, out.pendingActions.length], [2, 1, 1]);
        assert.ok(!/sealed-|secret-hash/.test(JSON.stringify(out)));

        await U.updateEmployee(admin, ann.id, { isActive: false });
        assert.equal(await prisma.oAuthGrant.count({ where: { userId: ann.id, revokedAt: null } }), 0, "deactivating cuts off apps");
        await assert.rejects(U.getEmployee(bob, ann.id), status(404));
        await V.erasePersonalData(admin, ann.id, ann.email);
        const pay = await prisma.salaryStructure.findUniqueOrThrow({ where: { userId: ann.id } });
        assert.deepEqual(pay.identifiers, { pan: "f1.sealed-pan" });
        const invoices = await prisma.contractorInvoice.findMany({ where: { userId: ann.id } });
        assert.deepEqual(invoices.map(i => [i.number, i.note]), [["1", null]]);
        assert.equal(await prisma.oAuthGrant.count({ where: { userId: ann.id } }), 0);
        assert.equal(await root.oAuthToken.count({ where: { hash: `secret-hash-${run}` } }), 0);
        assert.equal(await prisma.pendingAction.count({ where: { userId: ann.id } }), 0);
    }));
    await root.$disconnect();
});
