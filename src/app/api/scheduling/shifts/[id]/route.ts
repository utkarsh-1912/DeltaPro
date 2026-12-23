import { MANAGER_ROLES, parseBody, route } from "@/lib/api";
import { deleteShift, updateShift } from "@/services/scheduling/setup";
import { shiftSchema } from "../../shift-schema";

export const dynamic = "force-dynamic";

export const PATCH = route<{ id: string }>(async ({ req, user, params }) => updateShift(user, params.id, await parseBody(req, shiftSchema.partial())), { roles: MANAGER_ROLES });
export const DELETE = route<{ id: string }>(async ({ user, params }) => { await deleteShift(user, params.id); return { ok: true }; }, { roles: MANAGER_ROLES });
