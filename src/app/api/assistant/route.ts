import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { ask } from "@/services/assistant";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Ask in plain words. Never changes anything: a change comes back as `confirm` with a token. */
export const POST = route(async ({ req, user, org }) => ask(user, org, (await parseBody(req, z.object({ text: z.string().trim().min(1).max(300) }))).text));
