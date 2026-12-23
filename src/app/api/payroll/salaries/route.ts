import { PEOPLE_ADMIN_ROLES, route } from "@/lib/api";
import { listSalaries } from "@/services/payroll";

export const dynamic = "force-dynamic";

/** Every active employee with their salary (or null), and the fields each country's salary form needs. */
export const GET = route(async ({ user, org }) => listSalaries(user, org), { roles: PEOPLE_ADMIN_ROLES, feature: "payroll" });
