import { route } from "@/lib/api";
import { listConnections } from "@/services/oauth/connections";

export const dynamic = "force-dynamic";

/** The caller's connected assistants. Admins also get everyone's, and the apps waiting for a decision. */
export const GET = route(async ({ user, org }) => listConnections(user, org));
