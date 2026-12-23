import { MANAGER_ROLES, parseBody, route } from "@/lib/api";
import { deleteTeam, updateTeam } from "@/services/scheduling/setup";
import { teamSchema } from "../schema";

export const dynamic = "force-dynamic";

export const PATCH = route<{ id: string }>(async ({ req, user, params }) => updateTeam(user, params.id, await parseBody(req, teamSchema.partial())), { roles: MANAGER_ROLES });
export const DELETE = route<{ id: string }>(async ({ user, params }) => { await deleteTeam(user, params.id); return { ok: true }; }, { roles: MANAGER_ROLES });
