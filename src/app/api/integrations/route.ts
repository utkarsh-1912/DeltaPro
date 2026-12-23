import { z } from "zod";
import { Role } from "@prisma/client";
import { parseBody, route } from "@/lib/api";
import { createIntegration } from "@/integrations/manage";

export const dynamic = "force-dynamic";

const schema = z.object({
    provider: z.string(),
    name: z.string().trim().min(1).max(100),
    config: z.record(z.any()).default({}),
    credentials: z.record(z.any()).default({}),
    events: z.array(z.string()).optional(),
});

/** Adds another connection to an installed built-in plugin. */
export const POST = route(async ({ req, user, org }) => createIntegration(user, org, await parseBody(req, schema)), { roles: [Role.ADMIN], status: 201 });
