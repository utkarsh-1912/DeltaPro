import test from "node:test";
import assert from "node:assert/strict";
import { dbTest, makeOrg, status } from "./helpers";
import { packFor } from "@/services/payroll-packs";
import { annualIncomeTax, pfWage, professionalTax } from "@/services/payroll-packs/in";
import { assertAmount, roundMoney } from "@/services/payroll-packs/money";
import { toCsv } from "@/services/payroll";

const india = packFor("IN");
const indian = (unpaidDays: number, month = "2026-04", settings: object = { ptState: "KA" }) =>
    india.calculate({ currency: "INR", annualAmount: 600000, settings: india.schema.parse(settings), month, daysInMonth: 30, unpaidDays });

test("India: rebate, marginal relief and slabs", () => {
    assert.equal(annualIncomeTax(1275000, "NEW"), 0);
    assert.equal(annualIncomeTax(1285000, "NEW"), 10400);
    assert.equal(annualIncomeTax(1675000, "NEW"), 124800);
    assert.equal(annualIncomeTax(550000, "OLD"), 0);
});

test("India: professional tax by state", () => {
    assert.equal(professionalTax("MH", 50000, 2), 300);
    assert.equal(professionalTax("MH", 50000, 3), 200);
    assert.equal(professionalTax("MH_W", 25000, 3), 0);
    assert.equal(professionalTax("MH_W", 25001, 3), 200);
    assert.equal(professionalTax("KA", 24999, 1), 0);
    assert.equal(professionalTax("KA", 25000, 2), 300);
    assert.equal(professionalTax("NONE", 90000, 1), 0);
});

test("India: the provident fund ceiling changes on 17 September 2026", () => {
    assert.equal(pfWage(20000, true, "2026-08"), 15000);
    assert.equal(roundMoney(pfWage(20000, true, "2026-09"), "INR"), 17333.33); // EPFO's own example
    assert.equal(pfWage(20000, true, "2026-10"), 20000);
    assert.equal(pfWage(30000, true, "2026-10"), 25000);
    assert.equal(pfWage(30000, false, "2026-10"), 30000);
});

test("India: payslips add up and prorate", () => {
    const full = indian(0);
    assert.equal(full.gross, 48200);
    assert.equal(full.gross - full.totalDeductions, 46200);
    assert.equal(indian(15).gross, 24100);
    const none = indian(30);
    assert.equal(none.gross - none.totalDeductions, 0);
    const noPension = indian(0, "2026-04", { ptState: "KA", epsMember: false });
    assert.equal(noPension.totalEmployer, full.totalEmployer);
    assert.ok(!noPension.employerContributions.some(l => l.code === "EPS"));
});

test("other countries: only the lines the admin entered, in the currency's own units", () => {
    const pack = packFor("JP");
    assert.equal(pack.id, "GENERIC");
    const settings = pack.schema.parse({ deductions: [{ label: "Pension", kind: "percent", value: 9.15 }, { label: "Meals", kind: "fixed", value: 5000 }], employerContributions: [{ label: "Pension", kind: "percent", value: 9.15 }] });
    const r = pack.calculate({ currency: "JPY", annualAmount: 5000000, settings, month: "2026-10", daysInMonth: 31, unpaidDays: 0 });
    assert.equal(r.gross, 416667);
    assert.deepEqual(r.deductions.map(l => l.amount), [38125, 5000]);
    assert.equal(r.totalEmployer, 38125);
    const none = pack.calculate({ currency: "JPY", annualAmount: 5000000, settings, month: "2026-10", daysInMonth: 31, unpaidDays: 31 });
    assert.deepEqual([none.gross, none.totalDeductions, none.totalEmployer], [0, 0, 0]);
    assert.ok(!pack.schema.safeParse({ deductions: [{ label: "Tax", kind: "percent", value: 101 }] }).success);
});

test("money is rounded to the currency's units, and three-decimal currencies are refused", () => {
    assert.equal(roundMoney(1.005, "EUR"), 1.01);
    assert.equal(roundMoney(1234.5, "JPY"), 1235);
    assert.doesNotThrow(() => assertAmount(19.99, "EUR"));
    assert.throws(() => assertAmount(19.999, "EUR"), status(400));
    assert.throws(() => assertAmount(10.5, "JPY"), status(400));
    assert.throws(() => assertAmount(10, "KWD"), status(400));
});

test("CSV cells can't run as formulas, and negative numbers stay numbers", () => {
    assert.equal(toCsv([["=1+1", "+44 20", "-x", "@cmd", " =A1", 'a"b', -5, null]]), `'=1+1,'+44 20,'-x,'@cmd,' =A1,"a""b",-5,`);
});

test("payroll runs by country and currency", dbTest, async t => {
    const { prisma, rootPrisma: root } = await import("@/lib/prisma");
    const P = await import("@/services/payroll");
    const E = await import("@/services/expenses");
    const { org: made, users, inOrg } = await makeOrg("payruns", { hr: { role: "HR" }, asha: {}, emma: {}, leo: {}, carl: {} });
    const { hr, asha, emma, leo, carl } = users;
    const org = await root.organization.update({ where: { id: made.id }, data: { country: "GB", currency: "GBP", timezone: "Europe/London", locale: "en-GB" } });
    const other = await makeOrg("payother", { hr: { role: "HR" } });
    await root.employeeProfile.updateMany({ where: { organizationId: org.id }, data: { dateOfJoining: new Date("2025-01-06") } });
    await root.employeeProfile.update({ where: { userId: carl.id }, data: { workerType: "CONTRACTOR" } });
    const uk = { month: "2026-10", country: "GB", currency: "GBP" };
    const claim = async (who: any, amount: number, currency: string) => {
        const c = await E.submitExpenseClaim(who, { title: "Taxi", category: "TRAVEL", amount, currency, spentOn: "2026-10-05" });
        await E.decideExpenseClaim(hr, c.id, "APPROVED");
        return c.id;
    };

    await t.test("identifiers are encrypted, masked, kept when left out and useless on another row", () => inOrg(async () => {
        await P.saveSalary(hr, asha.id, { country: "IN", currency: "INR", annualAmount: 600000, settings: { ptState: "KA" }, identifiers: { pan: "abcde1234f", bankAccount: "123456789012" } });
        const raw = await root.salaryStructure.findUniqueOrThrow({ where: { userId: asha.id } });
        assert.ok(!/1234F|9012/.test(JSON.stringify(raw)));
        const again = await P.saveSalary(hr, asha.id, { country: "IN", currency: "INR", annualAmount: 600000, settings: { ptState: "KA" } });
        assert.deepEqual(again.identifiers, { pan: "••••234F", bankAccount: "••••9012" });
        await root.salaryStructure.create({ data: { organizationId: org.id, userId: leo.id, country: "IN", currency: "INR", annualAmount: 1, identifiers: raw.identifiers as object } });
        await assert.rejects(P.listSalaries(hr, org));
        await root.salaryStructure.delete({ where: { userId: leo.id } });
        assert.deepEqual(Object.keys(P.withoutBankDetails("IN", raw.identifiers)), ["pan"]);
        await assert.rejects(P.saveSalary(hr, asha.id, { country: "IN", currency: "INR", annualAmount: 1, identifiers: { pan: "nope" } }), status(400));
        await assert.rejects(P.saveSalary(hr, asha.id, { country: "IN", currency: "USD", annualAmount: 1000 }), status(400));
        await assert.rejects(P.saveSalary(hr, emma.id, { country: "GB", currency: "KWD", annualAmount: 1000 }), status(400));
        await assert.rejects(P.saveSalary(hr, carl.id, { country: "GB", currency: "GBP", annualAmount: 1000 }), status(409));
        await assert.rejects(P.saveSalary(emma, emma.id, { country: "GB", currency: "GBP", annualAmount: 1000 }), status(403));
        await assert.rejects(P.listSalaries(emma, org), status(403));
    }));

    let runId = "";
    await t.test("a run holds one country and currency, and says who and what it leaves out", () => inOrg(async () => {
        await P.saveSalary(hr, emma.id, { country: "GB", currency: "GBP", annualAmount: 60000, settings: { deductions: [{ label: "=Tax", kind: "percent", value: 20 }] } });
        await P.saveSalary(hr, leo.id, { country: "GB", currency: "GBP", annualAmount: 36000 });
        await root.employeeProfile.update({ where: { userId: leo.id }, data: { dateOfJoining: new Date("2026-11-02") } });
        await claim(emma, 100.1, "GBP");
        await claim(emma, 200.2, "GBP");
        await claim(emma, 40, "EUR");
        await assert.rejects(P.processPayroll(emma, org, uk), status(403));
        const run = await P.processPayroll(hr, org, uk);
        runId = run.id;
        assert.deepEqual(run.payslips.map(p => p.user.id), [emma.id]);
        assert.equal(run.payslips[0].gross, 5000);
        assert.equal(run.payslips[0].reimbursements, 300.3);
        assert.equal(run.payslips[0].net, 4300.3);
        assert.deepEqual(run.leftOut.claims.map(c => c.currency), ["EUR"]);
        assert.ok(run.leftOut.people.some(p => p.id === leo.id && /Joins/.test(p.reason)));
        assert.equal(await prisma.payslip.count({ where: { userId: emma.id, published: true } }), 0);
        assert.equal((await P.myPayslips(emma)).length, 0);
        await assert.rejects(other.inOrg(() => P.getPayrollRun(other.users.hr, org, run.id)), status(404));
        assert.ok((await P.payrollRegisterCsv(hr, run.id)).csv.includes("deduction: =Tax"));
        await assert.rejects(P.payrollRegisterCsv(hr, run.id, "statutory"), status(404));
    }));

    await t.test("a claim approved late is not marked paid, and finalizing twice works once", () => inOrg(async () => {
        const late = await claim(emma, 50, "GBP");
        await assert.rejects(P.finalizePayroll(hr, org, runId), status(409));
        assert.equal((await prisma.payrollRun.findUniqueOrThrow({ where: { id: runId } })).status, "DRAFT");
        assert.equal((await prisma.expenseClaim.findUniqueOrThrow({ where: { id: late } })).status, "APPROVED");
        assert.equal((await P.processPayroll(hr, org, uk)).payslips[0].reimbursements, 350.3);
        const both = await Promise.allSettled([P.finalizePayroll(hr, org, runId), P.finalizePayroll(hr, org, runId)]);
        assert.equal(both.filter(x => x.status === "fulfilled").length, 1);
        assert.equal((await prisma.expenseClaim.findUniqueOrThrow({ where: { id: late } })).status, "REIMBURSED");
        assert.equal(await prisma.expenseClaim.count({ where: { userId: emma.id, currency: "EUR", status: "APPROVED" } }), 1);
        await assert.rejects(P.processPayroll(hr, org, uk), status(409));
        await assert.rejects(P.deleteDraftRun(hr, runId), status(409));
        const slip = (await P.myPayslips(emma))[0];
        assert.equal((await P.getPayslip(emma, org, slip.id)).net, 4350.3);
        await assert.rejects(P.getPayslip(leo, org, slip.id), status(403));
        const paid = await Promise.allSettled([P.markPayrollPaid(hr, org, runId), P.markPayrollPaid(hr, org, runId)]);
        assert.equal(paid.filter(x => x.status === "fulfilled").length, 1);
    }));

    await t.test("another currency needs a rate, which is then fixed", () => inOrg(async () => {
        const run = await P.processPayroll(hr, org, { month: "2026-10", country: "IN", currency: "INR" });
        await assert.rejects(P.finalizePayroll(hr, org, run.id), status(400));
        await assert.rejects(P.markPayrollPaid(hr, org, run.id), status(409));
        const done = await P.finalizePayroll(hr, org, run.id, { fxRate: 0.0085 });
        assert.equal(done.fxRate, 0.0085);
        assert.equal(done.reporting!.net, roundMoney(done.totals.net! * 0.0085, "GBP"));
        const list = await P.listPayrollRuns(hr, org);
        assert.deepEqual(list.runs.map(r => r.currency).sort(), ["GBP", "INR"]);
        // If the company later reports in another currency, the old rate no longer applies.
        const moved = await P.listPayrollRuns(hr, { ...org, currency: "EUR" });
        assert.ok(moved.runs.every(r => r.reporting === null));
    }));

    await t.test("unpaid leave lowers pay, and a whole unpaid month pays nothing", () => inOrg(async () => {
        const leave = (startDate: string, endDate: string) => root.leaveRequest.create({ data: { organizationId: org.id, userId: emma.id, type: "UNPAID", startDate: new Date(startDate), endDate: new Date(endDate), duration: 1, status: "APPROVED", isPaid: false } });
        await leave("2027-03-01", "2027-03-02");
        const march = await P.processPayroll(hr, org, { ...uk, month: "2027-03" });
        const slip = march.payslips.find(p => p.user.id === emma.id)!;
        assert.equal(slip.unpaidDays, 2);
        assert.equal(slip.gross, roundMoney(5000 * 29 / 31, "GBP"));
        await leave("2027-04-01", "2027-04-30");
        const april = await P.processPayroll(hr, org, { ...uk, month: "2027-04" });
        assert.equal(april.payslips.find(p => p.user.id === emma.id)!.gross, 0);
    }));
});
