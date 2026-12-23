import { z } from "zod";
import { PEOPLE_ADMIN_ROLES, parseBody, route } from "@/lib/api";
import { createPolicy, listPolicies } from "@/services/leave-policies";
import { policySchema } from "./schema";

export const dynamic = "force-dynamic";

export const GET = route(async ({ user }) => listPolicies(user), { roles: PEOPLE_ADMIN_ROLES });

const schema = policySchema.extend({
    country: z.string().max(2), // "" = everyone
    code: z.string().max(30).optional(), // an existing kind of leave, to give one country its own rule
});

/** 409 with details.shortfall when people have already used more than the new allowance. */
export const POST = route(async ({ req, user }) => createPolicy(user, await parseBody(req, schema)), { roles: PEOPLE_ADMIN_ROLES, status: 201 });
