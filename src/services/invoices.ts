import { InvoiceStatus, Prisma, Role, WorkerType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit, notify } from "@/lib/activity";
import { HttpError, isPeopleAdmin, type SessionUser } from "@/lib/api";
import { newestFirst, type PageInput } from "@/lib/paging";
import { formatMoney } from "@/lib/region";
import { assertCurrency, roundMoney } from "./payroll-packs/money";
import { orgRegion } from "./region";

export type InvoiceLine = { description: string; quantity: number; rate: number };
export type InvoiceInput = { number: string; periodStart: string; periodEnd: string; currency: string; lines: InvoiceLine[]; note?: string | null };

const lineAmount = (l: InvoiceLine, currency: string) => roundMoney(l.quantity * l.rate, currency);
/** Each line is rounded first, so the lines people see add up to the total. */
export const invoiceTotal = (lines: InvoiceLine[], currency: string) => roundMoney(lines.reduce((n, l) => n + lineAmount(l, currency), 0), currency);

const INCLUDE = {
    user: { select: { id: true, name: true, email: true, image: true, profile: { select: { designation: true, location: { select: { country: true } } } } } },
    approver: { select: { id: true, name: true } },
} satisfies Prisma.ContractorInvoiceInclude;

const present = <T extends { lines: Prisma.JsonValue; currency: string }>(invoice: T) => ({
    ...invoice,
    lines: (invoice.lines as unknown as InvoiceLine[]).map(l => ({ ...l, amount: lineAmount(l, invoice.currency) })),
});

/** open: not paid yet. waiting: for this person to review, or to correct and send again. */
export const INVOICE_FILTERS = ["all", "open", "waiting"] as const;

/** HR and admins see everything that was submitted; everyone sees their own, drafts included. Totals and `count` ignore the page; totals ignore the filter too. */
export async function listInvoices(actor: SessionUser, filter: (typeof INVOICE_FILTERS)[number] = "all", page: PageInput = {}) {
    const mine = { userId: actor.id };
    const where: Prisma.ContractorInvoiceWhereInput = isPeopleAdmin(actor) ? { OR: [mine, { status: { not: InvoiceStatus.DRAFT } }] } : mine;
    const chosen: Prisma.ContractorInvoiceWhereInput = {
        all: {},
        open: { status: { not: InvoiceStatus.PAID } },
        waiting: { OR: [{ ...mine, status: InvoiceStatus.REJECTED }, ...(isPeopleAdmin(actor) ? [{ userId: { not: actor.id }, status: InvoiceStatus.SUBMITTED }] : [])] },
    }[filter];
    const [{ items, nextCursor }, count, sums, me] = await Promise.all([
        newestFirst.page(page, q => prisma.contractorInvoice.findMany({ where: { AND: [where, chosen, q.after] }, include: INCLUDE, orderBy: q.orderBy, take: q.take })),
        prisma.contractorInvoice.count({ where: { AND: [where, chosen] } }),
        prisma.contractorInvoice.groupBy({ by: ["status", "currency"], where, _sum: { total: true }, _count: true, orderBy: { currency: "asc" } }),
        prisma.user.findUnique({ where: { id: actor.id }, select: { profile: { select: { workerType: true, location: { select: { currency: true } } } } } }),
    ]);
    return {
        canCreate: me?.profile?.workerType === WorkerType.CONTRACTOR,
        canReview: isPeopleAdmin(actor),
        currency: me?.profile?.location?.currency ?? (await orgRegion()).currency,
        invoices: items.map(present),
        nextCursor,
        count,
        totals: sums.map(s => ({ status: s.status, currency: s.currency, amount: Number(s._sum.total ?? 0), count: s._count })),
    };
}

export async function getInvoice(actor: SessionUser, id: string) {
    const invoice = await prisma.contractorInvoice.findUnique({ where: { id }, include: INCLUDE });
    // A draft is private to its author, so for anyone else it doesn't exist yet.
    if (!invoice || (invoice.userId !== actor.id && (!isPeopleAdmin(actor) || invoice.status === InvoiceStatus.DRAFT))) throw new HttpError(404, "Invoice not found.");
    return present(invoice);
}

function prepare(input: InvoiceInput) {
    assertCurrency(input.currency);
    const periodStart = new Date(`${input.periodStart}T00:00:00Z`), periodEnd = new Date(`${input.periodEnd}T00:00:00Z`);
    if (Number.isNaN(periodStart.getTime()) || Number.isNaN(periodEnd.getTime())) throw new HttpError(400, "Enter the first and last day the invoice covers.");
    if (periodEnd < periodStart) throw new HttpError(400, "The last day is before the first day.");
    const lines = input.lines.map(({ description, quantity, rate }) => ({ description, quantity, rate }));
    const total = invoiceTotal(lines, input.currency);
    if (!(total > 0)) throw new HttpError(400, "The invoice adds up to zero. Enter a quantity and a rate.");
    if (total >= 1e12) throw new HttpError(400, "That total is too large. Split it over several invoices.");
    return { number: input.number, periodStart, periodEnd, currency: input.currency, lines, total, note: input.note || null };
}

/** Numbers are unique per contractor. */
async function withNumberCheck<T>(number: string, save: () => Promise<T>): Promise<T> {
    try {
        return await save();
    } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new HttpError(409, `You already have an invoice numbered ${number}. Use another number.`);
        throw e;
    }
}

export async function createInvoice(actor: SessionUser, input: InvoiceInput) {
    const profile = await prisma.employeeProfile.findUnique({ where: { userId: actor.id }, select: { workerType: true } });
    if (profile?.workerType !== WorkerType.CONTRACTOR) throw new HttpError(403, "Only contractors send invoices. Ask HR to change your worker type if you are one.");
    const data = prepare(input);
    const created = await withNumberCheck(input.number, () => prisma.contractorInvoice.create({ data: { ...data, userId: actor.id } }));
    return getInvoice(actor, created.id);
}

const EDITABLE = { in: [InvoiceStatus.DRAFT, InvoiceStatus.REJECTED] };

/** A draft or a rejected invoice can be corrected by its author. */
export async function updateInvoice(actor: SessionUser, id: string, input: InvoiceInput) {
    const invoice = await getInvoice(actor, id);
    if (invoice.userId !== actor.id) throw new HttpError(403, "Only the person who wrote an invoice can change it.");
    const data = prepare(input);
    const { count } = await withNumberCheck(input.number, () => prisma.contractorInvoice.updateMany({ where: { id, status: EDITABLE }, data }));
    if (count === 0) throw new HttpError(409, "This invoice was already sent and can't be changed.");
    return getInvoice(actor, id);
}

export async function deleteInvoice(actor: SessionUser, id: string) {
    const invoice = await getInvoice(actor, id);
    if (invoice.userId !== actor.id) throw new HttpError(403, "Only the person who wrote an invoice can delete it.");
    const { count } = await prisma.contractorInvoice.deleteMany({ where: { id, status: InvoiceStatus.DRAFT } });
    if (count === 0) throw new HttpError(409, "Only a draft can be deleted.");
}

export async function submitInvoice(actor: SessionUser, id: string) {
    const invoice = await getInvoice(actor, id);
    if (invoice.userId !== actor.id) throw new HttpError(403, "Only the person who wrote an invoice can send it.");
    const region = await orgRegion();
    await prisma.$transaction(async tx => {
        const { count } = await tx.contractorInvoice.updateMany({ where: { id, status: EDITABLE }, data: { status: InvoiceStatus.SUBMITTED, submittedAt: new Date(), approverId: null, decidedAt: null, decisionNote: null } });
        if (count === 0) throw new HttpError(409, "This invoice was already sent.");
        const sent = await tx.contractorInvoice.findUniqueOrThrow({ where: { id } });
        const reviewers = await tx.user.findMany({ where: { role: { in: [Role.HR, Role.ADMIN] }, isActive: true, id: { not: actor.id } }, select: { id: true }, take: 10 });
        for (const r of reviewers) await notify(tx, r.id, "Invoice to review", `${actor.name ?? actor.email} sent invoice ${sent.number} for ${formatMoney(sent.total, sent.currency, region)}.`, "task");
        await audit(tx, actor.id, "invoice.submitted", "ContractorInvoice", id, { number: sent.number, total: sent.total, currency: sent.currency });
    });
    return getInvoice(actor, id);
}

/** Approve, reject with a note, or record payment. Never your own invoice. DeltaPro doesn't send the money. */
export async function decideInvoice(actor: SessionUser, id: string, action: "approve" | "reject" | "pay", note?: string | null) {
    if (!isPeopleAdmin(actor)) throw new HttpError(403, "Only HR or an admin can review invoices.");
    const invoice = await getInvoice(actor, id);
    if (invoice.userId === actor.id) throw new HttpError(403, "You can't review your own invoice. Ask another admin or HR.");
    const reason = note?.trim();
    if (action === "reject" && !reason) throw new HttpError(400, "Say what needs to change, so they can correct it.");
    const step = {
        approve: { from: InvoiceStatus.SUBMITTED, data: { status: InvoiceStatus.APPROVED, approverId: actor.id, decidedAt: new Date(), decisionNote: reason || null }, title: "Invoice approved", text: "was approved for payment", conflict: "Only an invoice waiting for review can be approved. Refresh the page." },
        reject: { from: InvoiceStatus.SUBMITTED, data: { status: InvoiceStatus.REJECTED, approverId: actor.id, decidedAt: new Date(), decisionNote: reason }, title: "Invoice needs changes", text: `was sent back: ${reason}`, conflict: "Only an invoice waiting for review can be rejected. Refresh the page." },
        pay: { from: InvoiceStatus.APPROVED, data: { status: InvoiceStatus.PAID, paidAt: new Date() }, title: "Invoice paid", text: "was marked as paid", conflict: "Only an approved invoice can be marked as paid. Refresh the page." },
    }[action];
    await prisma.$transaction(async tx => {
        const { count } = await tx.contractorInvoice.updateMany({ where: { id, status: step.from }, data: step.data });
        if (count === 0) throw new HttpError(409, step.conflict);
        await notify(tx, invoice.userId, step.title, `Invoice ${invoice.number} ${step.text}.`, action === "reject" ? "alert" : "success");
        await audit(tx, actor.id, `invoice.${step.data.status.toLowerCase()}`, "ContractorInvoice", id, { number: invoice.number, total: invoice.total, currency: invoice.currency });
    });
    return getInvoice(actor, id);
}
