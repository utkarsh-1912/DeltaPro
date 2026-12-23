import { MANAGER_ROLES, parseBody, route } from "@/lib/api";
import { createTeam } from "@/services/scheduling/setup";
import { teamSchema } from "./schema";

export const dynamic = "force-dynamic";

export const POST = route(async ({ req, user }) => createTeam(user, await parseBody(req, teamSchema)), { roles: MANAGER_ROLES, status: 201 });
