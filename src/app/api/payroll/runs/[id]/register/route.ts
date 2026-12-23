import { PEOPLE_ADMIN_ROLES, route } from "@/lib/api";
import { payrollRegisterCsv } from "@/services/payroll";

export const dynamic = "force-dynamic";

/** Payroll register as CSV. ?export=<id> gives one of the country pack's own exports instead. */
export const GET = route<{ id: string }>(async ({ req, user, params }) => {
    const { filename, csv } = await payrollRegisterCsv(user, params.id, new URL(req.url).searchParams.get("export"));
    return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"` } });
}, { roles: PEOPLE_ADMIN_ROLES, feature: "payroll" });
