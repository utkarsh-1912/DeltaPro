import { MANAGER_ROLES, route } from "@/lib/api";
import { pageInput } from "@/lib/paging";
import { listApprovals } from "@/services/leave";

export const dynamic = "force-dynamic";

/** Requests waiting for the signed-in manager, with what is left and who else on the team is away then. ?cursor &limit */
export const GET = route(async ({ req, user }) => listApprovals(user, pageInput(req.url)), { roles: MANAGER_ROLES });
