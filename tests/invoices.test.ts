import test from "node:test";
import assert from "node:assert/strict";
import { dbTest, makeOrg, status } from "./helpers";
import { invoiceTotal } from "@/services/invoices";

test("invoice totals round each line, so they add up", () => {
    assert.equal(invoiceTotal([{ description: "a", quantity: 1, rate: 1.005 }, { description: "b", quantity: 3, rate: 33.33 }], "EUR"), 101);
    assert.equal(invoiceTotal([{ description: "a", quantity: 1.5, rate: 333 }], "JPY"), 500);
});

test("contractor invoices", dbTest, async t => {
    const { rootPrisma: root } = await import("@/lib/prisma");
    const I = await import("@/services/invoices");
    const { users, inOrg } = await makeOrg("invoices", { hr: { role: "HR" }, lead: { role: "PM" }, ana: {}, staff: {}, both: { role: "HR" } });
    const { admin, hr, lead, ana, staff, both } = users;
    const other = await makeOrg("invother", {});
    await root.employeeProfile.updateMany({ where: { userId: { in: [ana.id, both.id] } }, data: { workerType: "CONTRACTOR" } });
    const input = (number: string) => ({ number, periodStart: "2026-11-01", periodEnd: "2026-11-30", currency: "BRL", lines: [{ description: "Design", quantity: 10, rate: 150.5 }] });

    await t.test("only contractors write them, with sound input", () => inOrg(async () => {
        await assert.rejects(I.createInvoice(staff, input("1")), status(403));
        await assert.rejects(I.createInvoice(ana, { ...input("1"), currency: "KWD" }), status(400));
        await assert.rejects(I.createInvoice(ana, { ...input("1"), periodEnd: "2026-10-31" }), status(400));
        await assert.rejects(I.createInvoice(ana, { ...input("1"), lines: [{ description: "Free", quantity: 1, rate: 0 }] }), status(400));
        assert.equal((await I.createInvoice(ana, input("1"))).total, 1505);
        await assert.rejects(I.createInvoice(ana, input("1")), status(409));
    }));

    await t.test("draft, send, reject, correct, approve and pay, each once", () => inOrg(async () => {
        const { id } = await I.createInvoice(ana, input("2"));
        await assert.rejects(I.getInvoice(hr, id), status(404)); // drafts are private
        await assert.rejects(I.decideInvoice(hr, id, "approve"), status(404));
        const sent = await Promise.allSettled([I.submitInvoice(ana, id), I.submitInvoice(ana, id)]);
        assert.equal(sent.filter(x => x.status === "fulfilled").length, 1);
        await assert.rejects(I.updateInvoice(ana, id, input("2")), status(409));
        await assert.rejects(I.deleteInvoice(ana, id), status(409));
        await assert.rejects(I.getInvoice(staff, id), status(404));
        await assert.rejects(other.inOrg(() => I.getInvoice(other.users.admin, id)), status(404));
        await assert.rejects(I.decideInvoice(lead, id, "approve"), status(403));
        await assert.rejects(I.decideInvoice(hr, id, "pay"), status(409));
        await assert.rejects(I.decideInvoice(hr, id, "reject", " "), status(400));
        assert.equal((await I.decideInvoice(hr, id, "reject", "Add the purchase order")).status, "REJECTED");
        await I.updateInvoice(ana, id, { ...input("2"), note: "PO 77" });
        assert.equal((await I.submitInvoice(ana, id)).decisionNote, null);
        const decided = await Promise.allSettled([I.decideInvoice(hr, id, "approve"), I.decideInvoice(admin, id, "reject", "No")]);
        assert.equal(decided.filter(x => x.status === "fulfilled").length, 1);
        await root.contractorInvoice.update({ where: { id }, data: { status: "APPROVED" } });
        const paid = await Promise.allSettled([I.decideInvoice(hr, id, "pay"), I.decideInvoice(admin, id, "pay")]);
        assert.equal(paid.filter(x => x.status === "fulfilled").length, 1);
    }));

    await t.test("nobody reviews their own", () => inOrg(async () => {
        const { id } = await I.createInvoice(both, input("3"));
        await I.submitInvoice(both, id);
        for (const action of ["approve", "pay"] as const) await assert.rejects(I.decideInvoice(both, id, action), status(403));
        assert.equal((await I.decideInvoice(hr, id, "approve")).status, "APPROVED");
        assert.equal((await I.listInvoices(staff)).invoices.length, 0);
        assert.ok((await I.listInvoices(hr)).invoices.every(v => v.status !== "DRAFT"));
    }));
});
