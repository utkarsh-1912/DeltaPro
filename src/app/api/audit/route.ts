import { PEOPLE_ADMIN_ROLES, route } from "@/lib/api";
import { regionOf } from "@/lib/region";
import { listAuditLog } from "@/services/audit-log";

export const dynamic = "force-dynamic";

/** ?actorId (or "none" for automatic changes) &action &entityType &entityId &from &to (days in the organization's timezone) &cursor */
export const GET = route(async ({ req, user, org }) => {
    const p = new URL(req.url).searchParams;
    return listAuditLog(user, regionOf(org), { actorId: p.get("actorId"), action: p.get("action"), entityType: p.get("entityType"), entityId: p.get("entityId"), from: p.get("from"), to: p.get("to") }, p.get("cursor"));
}, { roles: PEOPLE_ADMIN_ROLES, feature: "audit" });
