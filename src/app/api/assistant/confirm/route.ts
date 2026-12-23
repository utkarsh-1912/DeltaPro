import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { confirmAction } from "@/services/assistant";

export const dynamic = "force-dynamic";

/** Carry out a change the person was shown and agreed to. */
export const POST = route(async ({ req, user }) => confirmAction(user, (await parseBody(req, z.object({ token: z.string().max(4000) }))).token));
