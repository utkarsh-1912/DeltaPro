import { z } from "zod";
import { Role } from "@prisma/client";
import { parseBody, route } from "@/lib/api";
import { setClientRule } from "@/services/oauth/connections";
import { assertSameOrigin } from "@/services/oauth/origin";

export const dynamic = "force-dynamic";

const schema = z.object({ clientId: z.string().trim().max(500), allowed: z.boolean(), maxScopes: z.array(z.string().max(50)).max(20).default([]) });

/** Allow an app up to some permissions, or block it. */
export const PUT = route(async ({ req, user, org }) => {
    assertSameOrigin(req);
    return setClientRule(user, org, await parseBody(req, schema));
}, { roles: [Role.ADMIN] });
