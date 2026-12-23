import { PEOPLE_ADMIN_ROLES, parseBody, route } from "@/lib/api";
import { deletePolicy, updatePolicy } from "@/services/leave-policies";
import { policySchema } from "../schema";

export const dynamic = "force-dynamic";

/** 409 with details.shortfall when people have already used more than the new allowance. */
export const PUT = route<{ id: string }>(async ({ req, user, params }) => updatePolicy(user, params.id, await parseBody(req, policySchema)), { roles: PEOPLE_ADMIN_ROLES });

/** DELETE /api/leave-policies/:id[?allowNegative=1] */
export const DELETE = route<{ id: string }>(async ({ req, user, params }) => deletePolicy(user, params.id, new URL(req.url).searchParams.get("allowNegative") === "1"), { roles: PEOPLE_ADMIN_ROLES });
