import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { askForClient } from "@/services/oauth/authorize";
import { assertSameOrigin } from "@/services/oauth/origin";

export const dynamic = "force-dynamic";

/** Asks the admins to allow an app. */
export const POST = route(async ({ req, user }) => {
    assertSameOrigin(req);
    return askForClient(user, (await parseBody(req, z.object({ clientId: z.string().max(500) }))).clientId);
});
