import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { decideInvoice, deleteInvoice, getInvoice, submitInvoice, updateInvoice } from "@/services/invoices";
import { invoiceSchema } from "../schema";

export const dynamic = "force-dynamic";

export const GET = route<{ id: string }>(async ({ user, params }) => getInvoice(user, params.id), { feature: "payroll" });

/** Replaces a draft or rejected invoice. */
export const PUT = route<{ id: string }>(async ({ req, user, params }) => updateInvoice(user, params.id, await parseBody(req, invoiceSchema)), { feature: "payroll" });

const schema = z.object({ action: z.enum(["submit", "approve", "reject", "pay"]), note: z.string().trim().max(500).nullable().optional() });

/** submit: the contractor. approve, reject (needs a note), pay (records a payment made elsewhere): HR or an admin. */
export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
    const { action, note } = await parseBody(req, schema);
    return action === "submit" ? submitInvoice(user, params.id) : decideInvoice(user, params.id, action, note);
}, { feature: "payroll" });

export const DELETE = route<{ id: string }>(async ({ user, params }) => {
    await deleteInvoice(user, params.id);
    return { ok: true };
}, { feature: "payroll" });
