import { PEOPLE_ADMIN_ROLES, route } from "@/lib/api";
import { auditOptions } from "@/services/audit-log";

export const dynamic = "force-dynamic";

/** Actions and people found in the log, for the filters. */
export const GET = route(async ({ user }) => auditOptions(user), { roles: PEOPLE_ADMIN_ROLES, feature: "audit" });
