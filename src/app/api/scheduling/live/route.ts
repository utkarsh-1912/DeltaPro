import { route } from "@/lib/api";
import { liveFloor } from "@/services/scheduling/live";

export const dynamic = "force-dynamic";

/** Who is on, due, late or away right now, in the organization's timezone. */
export const GET = route(async ({ user, org }) => liveFloor(user, org));
