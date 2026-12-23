import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { pageInput } from "@/lib/paging";
import { INVOICE_FILTERS, createInvoice, listInvoices } from "@/services/invoices";
import { invoiceSchema } from "./schema";

export const dynamic = "force-dynamic";

/** Contractors get their own invoices. HR and admins also get everyone's that were sent. ?filter=all (default), open or waiting &cursor &limit */
export const GET = route(async ({ req, user }) => {
    const filter = z.enum(INVOICE_FILTERS).parse(new URL(req.url).searchParams.get("filter") ?? "all");
    return listInvoices(user, filter, pageInput(req.url));
}, { feature: "payroll" });

/** Saves a draft. The total is worked out here from the lines. */
export const POST = route(async ({ req, user }) => createInvoice(user, await parseBody(req, invoiceSchema)), { feature: "payroll", status: 201 });
