import { route } from "@/lib/api";
import { homeOverview } from "@/services/home";

export const dynamic = "force-dynamic";

/** Everything the home page shows: what needs the caller, in order, and their own week. */
export const GET = route(async ({ user, org }) => homeOverview(user, org));
