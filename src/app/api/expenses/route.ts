import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { pageInput } from "@/lib/paging";
import { EXPENSE_CATEGORIES, EXPENSE_VIEWS, listExpenseClaims, submitExpenseClaim } from "@/services/expenses";

export const dynamic = "force-dynamic";

/** ?view=mine (default), review (waiting for my decision) or team. &cursor &limit */
export const GET = route(async ({ req, user }) => {
    const view = z.enum(EXPENSE_VIEWS).parse(new URL(req.url).searchParams.get("view") ?? "mine");
    return listExpenseClaims(user, view, pageInput(req.url));
}, { feature: "expenses" });

const schema = z.object({
    title: z.string().trim().min(2).max(200),
    category: z.enum(EXPENSE_CATEGORIES),
    amount: z.number().positive(),
    currency: z.string().length(3).toUpperCase().optional(),
    spentOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    description: z.string().trim().max(2000).nullable().optional(),
    receiptId: z.string().nullable().optional(),
});

export const POST = route(async ({ req, user }) => submitExpenseClaim(user, await parseBody(req, schema)), { feature: "expenses", status: 201 });
