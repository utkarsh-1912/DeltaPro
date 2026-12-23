import { route } from "@/lib/api";
import { board } from "@/services/scheduling/rotas";

export const dynamic = "force-dynamic";

/** Teams the caller can see, plus members, shifts, rotas and time off for one of them. */
export const GET = route(async ({ req, user }) => board(user, new URL(req.url).searchParams.get("teamId")));
