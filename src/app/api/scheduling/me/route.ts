import { route } from "@/lib/api";
import { mySchedule } from "@/services/scheduling/rotas";

export const dynamic = "force-dynamic";

/** The caller's upcoming shifts and weekend cover. */
export const GET = route(async ({ user }) => mySchedule(user));
