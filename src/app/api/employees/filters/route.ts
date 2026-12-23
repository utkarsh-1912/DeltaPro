import { route } from "@/lib/api";
import { directoryFilters } from "@/services/users";

export const dynamic = "force-dynamic";

/** The departments, countries and statuses in the directory, and how many people it holds. */
export const GET = route(async ({ user }) => directoryFilters(user));
