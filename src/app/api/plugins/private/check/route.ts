import { z } from "zod";
import { Role } from "@prisma/client";
import { parseBody, route } from "@/lib/api";
import { checkPrivatePlugin } from "@/services/plugins";

export const dynamic = "force-dynamic";

/** What a pasted manifest would do. Saves nothing. */
export const POST = route(async ({ req, user, org }) => checkPrivatePlugin(user, org, (await parseBody(req, z.object({ manifest: z.record(z.unknown()) }))).manifest), { roles: [Role.ADMIN] });
