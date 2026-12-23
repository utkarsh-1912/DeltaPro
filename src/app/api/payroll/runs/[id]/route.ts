import { z } from "zod";
import { PEOPLE_ADMIN_ROLES, parseBody, route } from "@/lib/api";
import { deleteDraftRun, finalizePayroll, getPayrollRun, markPayrollPaid } from "@/services/payroll";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const GET = route<{ id: string }>(async ({ user, org, params }) => getPayrollRun(user, org, params.id), { roles: PEOPLE_ADMIN_ROLES, feature: "payroll" });

const schema = z.object({ action: z.enum(["finalize", "pay"]), fxRate: z.number().min(0.00000001).max(1_000_000_000).nullable().optional() });

/** finalize: lock and publish payslips, with the rate to the reporting currency if it differs. pay: record that salaries were sent. */
export const PATCH = route<{ id: string }>(async ({ req, user, org, params }) => {
    const { action, fxRate } = await parseBody(req, schema);
    return action === "finalize" ? finalizePayroll(user, org, params.id, { fxRate }) : markPayrollPaid(user, org, params.id);
}, { roles: PEOPLE_ADMIN_ROLES, feature: "payroll" });

export const DELETE = route<{ id: string }>(async ({ user, params }) => {
    await deleteDraftRun(user, params.id);
    return { ok: true };
}, { roles: PEOPLE_ADMIN_ROLES, feature: "payroll" });
