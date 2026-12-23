import { z } from "zod";
import { Plan, Role, type Organization } from "@prisma/client";
import { isPeopleAdmin, parseBody, route, type SessionUser } from "@/lib/api";
import { billingOverview } from "@/services/billing";
import { freshOrganization, organizationOverview, updateOrganization } from "@/services/organizations";

export const dynamic = "force-dynamic";

/** Only admins and HR see the subscription. */
const overview = async (user: SessionUser, org: Organization) => {
    const [organization, billing] = await Promise.all([organizationOverview(org), isPeopleAdmin(user) ? billingOverview() : null]);
    return { ...organization, billing };
};

/** Current organization, plan, seat usage, the plan catalogue and the subscription. Read fresh, so a payment shows at once. */
export const GET = route(async ({ user, org }) => overview(user, (await freshOrganization(org.id)) ?? org));

const schema = z.object({
    name: z.string().trim().min(2).max(100).optional(),
    domain: z.string().trim().toLowerCase().max(100).nullable().optional(),
    allowDomainJoin: z.boolean().optional(),
    country: z.string().length(2).optional(),
    currency: z.string().length(3).optional(),
    timezone: z.string().max(60).optional(),
    locale: z.string().max(35).optional(),
    workDays: z.array(z.number().int()).max(7).optional(),
    weekStart: z.number().int().optional(),
    weeklyHours: z.number().optional(),
    plan: z.nativeEnum(Plan).optional(),
    attendanceLop: z.boolean().optional(),
});

/** Region settings are cached in the sign-in token, so other people see them within 5 minutes. */
export const PATCH = route(async ({ req, user, org }) => overview(user, await updateOrganization(user, org.id, await parseBody(req, schema))), { roles: [Role.ADMIN] });
