import { z } from "zod";
import { PEOPLE_ADMIN_ROLES, parseBody, route } from "@/lib/api";
import { isCountry } from "@/lib/region";
import { saveSalary } from "@/services/payroll";

export const dynamic = "force-dynamic";

const schema = z.object({
    country: z.string().refine(isCountry, "Choose a country from the list"),
    currency: z.string().length(3).toUpperCase(),
    annualAmount: z.number().positive(),
    settings: z.record(z.unknown()).optional(), // validated by the country's payroll pack
    identifiers: z.record(z.string().max(60).nullable()).optional(),
});

export const PUT = route<{ userId: string }>(async ({ req, user, params }) => saveSalary(user, params.userId, await parseBody(req, schema)), { roles: PEOPLE_ADMIN_ROLES, feature: "payroll" });
