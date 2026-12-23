import { PEOPLE_ADMIN_ROLES, route } from "@/lib/api";
import { attendanceSummaryCsv } from "@/services/payroll";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** GET /api/payroll/export?month=2026-10: attendance and leave per person as CSV, for payroll done elsewhere. In every plan. */
export const GET = route(async ({ req, user }) => {
    const month = new URL(req.url).searchParams.get("month") ?? new Date().toISOString().slice(0, 7);
    const { filename, csv } = await attendanceSummaryCsv(user, month);
    return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"` } });
}, { roles: PEOPLE_ADMIN_ROLES });
