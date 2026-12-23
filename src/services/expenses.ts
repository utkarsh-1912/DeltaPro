import { WorkerType, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit, notify } from "@/lib/activity";
import { HttpError, assertCanApproveFor, canActOnUser, isManager, isPeopleAdmin, scopeByUser, type SessionUser } from "@/lib/api";
import { sortedBy, type PageInput } from "@/lib/paging";
import { formatMoney } from "@/lib/region";
import { assertAmount } from "./payroll-packs/money";
import { orgRegion, regionForUser } from "./region";
import { approversFor } from "./shared";

export const EXPENSE_CATEGORIES = ["TRAVEL", "MEALS", "LODGING", "SUPPLIES", "INTERNET", "TRAINING", "OTHER"] as const;
export const EXPENSE_VIEWS = ["mine", "review", "team"] as const;
const PERSON = { select: { id: true, name: true, email: true, image: true } } as const;

/**
 * mine: my claims. review: claims waiting for my decision. team: my reports' claims, or everyone's
 * for HR and admins. A page at a time; totals cover every matching claim, per status and currency.
 */
export async function listExpenseClaims(actor: SessionUser, view: (typeof EXPENSE_VIEWS)[number], page: PageInput = {}) {
    if (view !== "mine" && !isManager(actor)) throw new HttpError(403, "Only managers, HR and admins can see other people's claims.");
    const scope = scopeByUser(actor) as Prisma.ExpenseClaimWhereInput;
    const waiting: Prisma.ExpenseClaimWhereInput = { AND: [scope, { status: "SUBMITTED", userId: { not: actor.id } }] };
    const where: Prisma.ExpenseClaimWhereInput = view === "mine" ? { userId: actor.id } : view === "review" ? waiting : scope;
    const [{ items: claims, nextCursor }, sums, toReview] = await Promise.all([
        sortedBy({ field: "createdAt", dir: view === "review" ? "asc" : "desc", kind: "date" }).page(page, q =>
            prisma.expenseClaim.findMany({ where: { AND: [where, q.after] }, include: { user: PERSON, approver: { select: { id: true, name: true } } }, orderBy: q.orderBy, take: q.take })),
        prisma.expenseClaim.groupBy({ by: ["status", "currency"], where, _sum: { amount: true }, _count: true, orderBy: { currency: "asc" } }),
        isManager(actor) ? prisma.expenseClaim.count({ where: waiting }) : 0,
    ]);
    return { view, claims, nextCursor, toReview, totals: sums.map(s => ({ status: s.status, currency: s.currency, amount: Number(s._sum.amount ?? 0), count: s._count })) };
}

/** Payroll pays a claim only when the person is an employee paid in the claim's currency. */
async function paidByPayroll(userId: string, currency: string) {
    return (await prisma.salaryStructure.count({ where: { userId, currency, user: { isActive: true, OR: [{ profile: { is: null } }, { profile: { is: { workerType: WorkerType.EMPLOYEE } } }] } } })) > 0;
}

/** A claim with what helps decide it: the person's recent claims, possible duplicates and how it would be paid. */
export async function getExpenseClaim(actor: SessionUser, id: string) {
    const claim = await prisma.expenseClaim.findUnique({ where: { id }, include: { user: { select: { ...PERSON.select, profile: { select: { designation: true, department: true } } } }, approver: { select: { id: true, name: true } } } });
    if (!claim) throw new HttpError(404, "Claim not found.");
    if (!(await canActOnUser(actor, claim.userId))) throw new HttpError(403, "You can only see your own claims and your team's.");
    const pick = { id: true, title: true, category: true, amount: true, currency: true, spentOn: true, status: true } as const;
    const others = { userId: claim.userId, id: { not: id }, status: { not: "CANCELLED" } };
    const [recent, similar, payroll] = await Promise.all([
        prisma.expenseClaim.findMany({ where: { ...others, category: claim.category }, select: pick, orderBy: { spentOn: "desc" }, take: 4 }),
        prisma.expenseClaim.findMany({ where: { ...others, amount: claim.amount, currency: claim.currency, spentOn: { gte: new Date(claim.spentOn.getTime() - 7 * 86400000), lte: new Date(claim.spentOn.getTime() + 7 * 86400000) } }, select: pick, take: 3 }),
        paidByPayroll(claim.userId, claim.currency),
    ]);
    return { claim, recent, similar, paidByPayroll: payroll };
}

export type ExpenseInput = { title: string; category: string; amount: number; currency?: string; spentOn: string; description?: string | null; receiptId?: string | null };

export async function submitExpenseClaim(actor: SessionUser, input: ExpenseInput) {
    if (!EXPENSE_CATEGORIES.includes(input.category as any)) throw new HttpError(400, `Category must be one of ${EXPENSE_CATEGORIES.join(", ")}.`);
    const region = await regionForUser(actor.id);
    const currency = input.currency ?? region.currency;
    assertAmount(input.amount, currency);
    const spentOn = new Date(`${input.spentOn}T00:00:00Z`);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: region.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    if (Number.isNaN(spentOn.getTime()) || input.spentOn > today) throw new HttpError(400, "The expense date must be today or earlier.");
    if (input.receiptId) {
        const doc = await prisma.document.findUnique({ where: { id: input.receiptId }, select: { userId: true } });
        if (!doc || doc.userId !== actor.id) throw new HttpError(400, "Receipt not found. Attach it again.");
    }
    return prisma.$transaction(async tx => {
        const created = await tx.expenseClaim.create({
            data: { userId: actor.id, title: input.title, category: input.category, amount: input.amount, currency, spentOn, description: input.description ?? null, receiptId: input.receiptId ?? null },
        });
        for (const a of await approversFor(actor.id, tx)) {
            await notify(tx, a.id, "Expense claim", `${actor.name ?? actor.email} claimed ${formatMoney(input.amount, currency, region)} for ${input.title}.`, "alert");
        }
        return created;
    });
}

export async function decideExpenseClaim(actor: SessionUser, id: string, status: "APPROVED" | "REJECTED", note?: string | null) {
    const claim = await prisma.expenseClaim.findUnique({ where: { id } });
    if (!claim) throw new HttpError(404, "Claim not found.");
    await assertCanApproveFor(actor, claim.userId);
    const outcome = status === "REJECTED" ? note || "it was not approved" : (await paidByPayroll(claim.userId, claim.currency)) ? "it will be paid with the next payroll" : "HR will pay it separately";
    await prisma.$transaction(async tx => {
        const { count } = await tx.expenseClaim.updateMany({ where: { id, status: "SUBMITTED" }, data: { status, approverId: actor.id, decidedAt: new Date(), decisionNote: note || null } });
        if (count === 0) throw new HttpError(409, "This claim was already decided or cancelled. Refresh the page.");
        await notify(tx, claim.userId, status === "APPROVED" ? "Expense approved" : "Expense rejected", `${claim.title}: ${outcome}.`, status === "APPROVED" ? "success" : "alert");
        await audit(tx, actor.id, `expense.${status.toLowerCase()}`, "ExpenseClaim", id, { amount: claim.amount, currency: claim.currency });
    });
    return prisma.expenseClaim.findUnique({ where: { id } });
}

export async function cancelExpenseClaim(actor: SessionUser, id: string) {
    const claim = await prisma.expenseClaim.findUnique({ where: { id } });
    if (!claim) throw new HttpError(404, "Claim not found.");
    if (claim.userId !== actor.id && !isPeopleAdmin(actor)) throw new HttpError(403, "You can only cancel your own claims.");
    const { count } = await prisma.expenseClaim.updateMany({ where: { id, status: "SUBMITTED" }, data: { status: "CANCELLED" } });
    if (count === 0) throw new HttpError(409, "Only a claim that is waiting for approval can be cancelled.");
}

/** Records that a claim was paid outside payroll, by bank transfer or petty cash. */
export async function markReimbursed(actor: SessionUser, id: string) {
    if (!isPeopleAdmin(actor)) throw new HttpError(403, "Only HR or an admin can mark claims as paid.");
    const claim = await prisma.expenseClaim.findUnique({ where: { id }, select: { userId: true, title: true, amount: true, currency: true } });
    if (!claim) throw new HttpError(404, "Claim not found.");
    if (claim.userId === actor.id) throw new HttpError(403, "Someone else has to mark your own claim as paid.");
    const region = await orgRegion();
    await prisma.$transaction(async tx => {
        const { count } = await tx.expenseClaim.updateMany({ where: { id, status: "APPROVED", payslipId: null }, data: { status: "REIMBURSED", reimbursedAt: new Date() } });
        if (count === 0) throw new HttpError(409, "Only an approved claim that hasn't been paid can be marked as paid.");
        await notify(tx, claim.userId, "Expense paid", `${claim.title}: ${formatMoney(claim.amount, claim.currency, region)} was marked as paid.`, "success");
        await audit(tx, actor.id, "expense.reimbursed", "ExpenseClaim", id, { amount: claim.amount, currency: claim.currency });
    });
}
