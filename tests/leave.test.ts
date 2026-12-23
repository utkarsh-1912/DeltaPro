import test from "node:test";
import assert from "node:assert/strict";
import { dbTest, makeOrg, status } from "./helpers";

const rule = { name: "Vacation", days: 20, paid: true, carryOverDays: 0, active: true };

test("a country's rule replaces the one for everyone", async () => {
    const { effectivePolicies, entitlement } = await import("@/services/leave-policies");
    const p = (code: string, country: string, days: number, active = true) => ({ code, country, days, active, name: code });
    const all = [p("SICK", "DE", 30), p("SICK", "", 10), p("VACATION", "", 20), p("VACATION", "BR", 0, false), p("CASUAL", "", 12), p("OLD", "", 5, false)];
    const get = (country: string) => effectivePolicies(all, country).map(x => `${x.code}:${x.days}`);
    assert.deepEqual(get("DE"), ["CASUAL:12", "SICK:30", "VACATION:20"]);
    assert.deepEqual(get("BR"), ["CASUAL:12", "SICK:10"], "a country can switch one off");
    assert.equal(entitlement({ days: 20, carryOverDays: 5 }, 8), 25);
    assert.equal(entitlement({ days: 20, carryOverDays: 5 }, 2.5), 22.5);
    assert.equal(entitlement({ days: 20, carryOverDays: 5 }, -3), 20);
});

test("leave policies, balances and requests", dbTest, async t => {
    const { prisma, rootPrisma: root } = await import("@/lib/prisma");
    const L = await import("@/services/leave");
    const P = await import("@/services/leave-policies");
    const { users, inOrg } = await makeOrg("leave", { hr: { role: "HR" }, lead: { role: "PM" }, ana: { manager: "lead" }, kofi: { manager: "lead" }, solo: {} });
    const { hr, lead, ana, kofi, solo } = users;
    const year = await inOrg(() => P.currentLeaveYear());
    const next = year + 1;
    // The first Monday of a month next year, plus some days.
    const day = (month: number, plus = 0) => {
        const d = new Date(Date.UTC(next, month - 1, 1));
        d.setUTCDate(1 + ((8 - d.getUTCDay()) % 7) + plus);
        return d.toISOString().slice(0, 10);
    };
    const balance = (userId: string, type: string, y = year) => prisma.leaveBalance.findUnique({ where: { userId_type_year: { userId, type, year: y } } });
    const policy = (code: string, country = "") => prisma.leavePolicy.findFirstOrThrow({ where: { code, country } });
    const ask = (who: any, type: string, startDate: string, endDate = startDate, isHalfDay = false) => L.createLeaveRequest(who, { type, startDate, endDate, isHalfDay });

    await t.test("balances come from the policies, and unused days carry over up to the limit", () => inOrg(async () => {
        await prisma.leaveBalance.create({ data: { userId: ana.id, type: "VACATION", year: year - 1, total: 20, used: 12, available: 8 } });
        await L.ensureBalances(ana.id, year);
        assert.equal((await balance(ana.id, "VACATION"))!.total, 20);
        assert.equal(await balance(ana.id, "UNPAID"), null);
        await assert.rejects(P.updatePolicy(lead, (await policy("VACATION")).id, rule), status(403));
        await P.updatePolicy(hr, (await policy("VACATION")).id, { ...rule, carryOverDays: 5 });
        await Promise.all([L.ensureBalances(ana.id, year), L.ensureBalances(ana.id, year)]);
        const b = (await balance(ana.id, "VACATION"))!;
        assert.deepEqual([b.total, b.available], [25, 25], "added once");
        assert.equal((await balance(kofi.id, "VACATION"))!.total, 20, "nothing recorded last year, nothing carried");
        await L.ensureBalances(ana.id, next);
        assert.equal((await balance(ana.id, "VACATION", next))!.total, 20, "this year isn't over, so nothing is carried yet");
        await L.ensureBalances(solo.id, year - 1);
        assert.equal(await balance(solo.id, "VACATION", year - 1), null, "past years aren't invented");
    }));

    await t.test("a balance never goes below zero unnoticed", () => inOrg(async () => {
        await prisma.leaveBalance.update({ where: { userId_type_year: { userId: kofi.id, type: "VACATION", year } }, data: { used: 15, available: 5 } });
        const { id } = await policy("VACATION");
        await assert.rejects(P.updatePolicy(hr, id, { ...rule, days: 10 }), (e: any) => e.status === 409 && e.details.shortfall.length === 1 && e.details.shortfall[0].userId === kofi.id);
        assert.equal((await policy("VACATION")).days, 20, "nothing was saved");
        assert.equal((await balance(ana.id, "VACATION"))!.total, 25);
        await P.updatePolicy(hr, id, { ...rule, days: 15 });
        assert.equal((await balance(kofi.id, "VACATION"))!.available, 0, "exactly used up is fine");
        await P.updatePolicy(hr, id, { ...rule, days: 10, allowNegative: true });
        const b = (await balance(kofi.id, "VACATION"))!;
        assert.deepEqual([b.total, b.used, b.available], [10, 15, -5]);
        await P.updatePolicy(hr, id, rule);
        assert.equal((await balance(kofi.id, "VACATION"))!.available, 5);
    }));

    await t.test("country rules, custom kinds of leave and safe deletion", () => inOrg(async () => {
        const at = await prisma.location.create({ data: { name: "Berlin", country: "DE", currency: "EUR", timezone: "Europe/Berlin" } });
        await prisma.employeeProfile.update({ where: { userId: solo.id }, data: { locationId: at.id } });
        const german = await P.createPolicy(hr, { ...rule, days: 30, country: "DE", code: "VACATION" });
        assert.equal((await balance(solo.id, "VACATION"))!.total, 30);
        assert.equal((await balance(ana.id, "VACATION"))!.total, 20);
        await assert.rejects(P.createPolicy(hr, { ...rule, country: "DE", code: "VACATION" }), status(409));
        await assert.rejects(P.createPolicy(hr, { ...rule, country: "" }), status(409), "same name again");
        await assert.rejects(P.createPolicy(hr, { ...rule, name: "Odd", days: 1.3, country: "" }), status(400));
        await P.deletePolicy(hr, german.id);
        await L.ensureBalances(solo.id, year);
        assert.equal((await balance(solo.id, "VACATION"))!.total, 20);
        assert.equal((await P.createPolicy(hr, { ...rule, name: "Casual", days: 12, country: "" })).code, "CASUAL");
        assert.match((await P.createPolicy(hr, { ...rule, name: "育児休暇", days: 5, country: "" })).code, /^LEAVE_\d+$/);
    }));

    await t.test("requests use working days, halves and only kinds the person gets", () => inOrg(async () => {
        await assert.rejects(ask(ana, "SABBATICAL", day(3)), status(400));
        await assert.rejects(ask(ana, "VACATION", day(3, 5), day(3, 6)), status(400), "a weekend");
        await assert.rejects(ask(ana, "VACATION", day(3, 1), day(3)), status(400));
        await assert.rejects(ask(ana, "VACATION", day(3), day(3, 1), true), status(400), "a half day over two days");
        await assert.rejects(ask(ana, "VACATION", `${year}-12-31`, `${next}-01-04`), status(400), "across a year end");
        await assert.rejects(ask(ana, "SICK", day(3), day(3, 11)).then(() => ask(ana, "SICK", day(4), day(4, 4))), status(400), "10 of 10 already waiting");
        assert.equal((await ask(ana, "CASUAL", day(5), day(5), true)).duration, 0.5);
        const unpaid = await ask(ana, "UNPAID", day(6), day(6, 11));
        assert.deepEqual([unpaid.isPaid, unpaid.duration], [false, 10]);
        assert.equal((await ask(ana, "VACATION", day(7), day(7, 7))).duration, 6);
    }));

    await t.test("sending the same request twice books it once", () => inOrg(async () => {
        const r = await Promise.allSettled([ask(kofi, "VACATION", day(7)), ask(kofi, "VACATION", day(7))]);
        assert.equal(r.filter(x => x.status === "fulfilled").length, 1);
        assert.equal((r.find(x => x.status === "rejected") as any).reason.status, 409);
    }));

    await t.test("the approver sees who else is away, and approval happens once", () => inOrg(async () => {
        assert.deepEqual((await L.listApprovals(ana)).items, []);
        const mine = (await L.listApprovals(lead)).items;
        const kofis = mine.find(r => r.user.id === kofi.id)!;
        assert.deepEqual(kofis.alsoAway.map(a => [a.name, a.status]), [["ana", "PENDING"]]);
        await assert.rejects(L.decideLeave(ana, kofis.id, "APPROVED"), status(403));
        await assert.rejects(L.decideLeave(kofi, kofis.id, "APPROVED"), status(403));
        const r = await Promise.allSettled([L.decideLeave(lead, kofis.id, "APPROVED"), L.decideLeave(hr, kofis.id, "APPROVED")]);
        assert.equal(r.filter(x => x.status === "fulfilled").length, 1);
        assert.deepEqual([(await balance(kofi.id, "VACATION", next))!.used, (await balance(kofi.id, "VACATION", next))!.available], [1, 19]);
        await L.decideLeave(kofi, kofis.id, "CANCELLED");
        assert.equal((await balance(kofi.id, "VACATION", next))!.available, 20);
        await assert.rejects(L.decideLeave(lead, kofis.id, "APPROVED"), status(409));
    }));

    await t.test("the team calendar keeps pending requests and reasons private", () => inOrg(async () => {
        const month = day(7).slice(0, 7);
        const row = async (who: any) => (await L.teamCalendar(who, { month })).people.find(p => p.id === ana.id)?.absences;
        assert.equal((await row(lead))!.length, 1);
        assert.equal((await row(ana))!.length, 1);
        assert.equal((await row(kofi))!.length, 0, "a colleague doesn't see what isn't approved");
        assert.equal(await row(solo), undefined, "not on the team");
        const id = (await L.listApprovals(lead)).items.find(r => r.startDate === day(7))!.id;
        await L.decideLeave(lead, id, "APPROVED");
        const seen = (await row(kofi))!;
        assert.equal(seen.length, 1);
        assert.ok(!/reason|type|vacation/i.test(JSON.stringify(seen)));
        await assert.rejects(L.teamCalendar(lead, { month, everyone: true }), status(403));
        assert.equal((await L.teamCalendar(hr, { month, everyone: true })).people.length, 6);
        await assert.rejects(L.getBalances(kofi, ana.id), status(403));
    }));

    await t.test("a used kind of leave can be switched off but not erased, and other organizations can't touch it", async () => {
        const casual = await inOrg(() => policy("CASUAL"));
        await assert.rejects(inOrg(() => P.deletePolicy(hr, casual.id)), status(409));
        await inOrg(() => P.updatePolicy(hr, casual.id, { ...rule, name: "Casual", days: 12, active: false }));
        await assert.rejects(inOrg(() => ask(ana, "CASUAL", day(9))), status(400));
        const other = await makeOrg("leave-other");
        await assert.rejects(other.inOrg(() => P.updatePolicy(other.users.admin, casual.id, rule)), status(404));
        await assert.rejects(other.inOrg(() => L.getBalances(other.users.admin, ana.id)), status(400));
    });

    await root.$disconnect();
});
