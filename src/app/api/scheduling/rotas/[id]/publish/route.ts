import { MANAGER_ROLES, route } from "@/lib/api";
import { publishRota } from "@/services/scheduling/rotas";

export const dynamic = "force-dynamic";

/** Publishing notifies the team and sends the rota to calendar and chat connectors. */
export const POST = route<{ id: string }>(async ({ user, params }) => publishRota(user, params.id), { roles: MANAGER_ROLES });
