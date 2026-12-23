import { z } from "zod";
import { Role } from "@prisma/client";
import { parseBody, route } from "@/lib/api";
import { savePrivatePlugin } from "@/services/plugins";

export const dynamic = "force-dynamic";

const schema = z.object({
    manifest: z.record(z.unknown()),
    digest: z.string().length(64),
    config: z.record(z.any()).default({}),
    credentials: z.record(z.any()).default({}),
});

/** Installs or updates a plugin from a pasted manifest, for this organization only. */
export const POST = route(async ({ req, user, org }) => savePrivatePlugin(user, org, await parseBody(req, schema)), { roles: [Role.ADMIN], status: 201 });
