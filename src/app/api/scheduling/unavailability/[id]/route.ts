import { MANAGER_ROLES, route } from "@/lib/api";
import { removeUnavailability } from "@/services/scheduling/setup";

export const dynamic = "force-dynamic";

export const DELETE = route<{ id: string }>(async ({ user, params }) => { await removeUnavailability(user, params.id); return { ok: true }; }, { roles: MANAGER_ROLES });
