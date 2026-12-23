import { route } from "@/lib/api";
import { projectTeams } from "@/services/workspace";

export const dynamic = "force-dynamic";

/** Teams the caller may put on a project. Empty for people who don't manage one. */
export const GET = route(async ({ user }) => projectTeams(user));
