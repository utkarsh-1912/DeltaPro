import { z } from "zod";
import { PEOPLE_ADMIN_ROLES, parseBody, route } from "@/lib/api";
import { isCountry } from "@/lib/region";
import { listPayrollRuns, processPayroll } from "@/services/payroll";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const GET = route(async ({ user, org }) => listPayrollRuns(user, org), { roles: PEOPLE_ADMIN_ROLES, feature: "payroll" });

const schema = z.object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    country: z.string().refine(isCountry, "Choose a country from the list"),
    currency: z.string().length(3).toUpperCase(),
});

/** Builds or rebuilds the draft for a month, country and currency. */
export const POST = route(async ({ req, user, org }) => processPayroll(user, org, await parseBody(req, schema)), { roles: PEOPLE_ADMIN_ROLES, feature: "payroll" });
