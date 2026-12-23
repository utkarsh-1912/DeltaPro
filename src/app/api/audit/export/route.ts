import { PEOPLE_ADMIN_ROLES, route } from "@/lib/api";
import { localNow, regionOf } from "@/lib/region";
import { exportAuditCsv } from "@/services/audit-log";

export const dynamic = "force-dynamic";

/** CSV of every entry that matches the same filters as GET /api/audit. POST, because the export is recorded in the log. */
export const POST = route(async ({ req, user, org }) => {
    const p = new URL(req.url).searchParams;
    const region = regionOf(org);
    const csv = await exportAuditCsv(user, region, { actorId: p.get("actorId"), action: p.get("action"), entityType: p.get("entityType"), entityId: p.get("entityId"), from: p.get("from"), to: p.get("to") });
    return new Response(csv, {
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="audit-log-${localNow(region.timezone).day}.csv"`, "Cache-Control": "private, no-store" },
    });
}, { roles: PEOPLE_ADMIN_ROLES, feature: "audit" });
