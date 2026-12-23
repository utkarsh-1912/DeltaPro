import { z } from "zod";
import { MANAGER_ROLES, parseBody, route } from "@/lib/api";
import { generateRota } from "@/services/scheduling/rotas";

export const dynamic = "force-dynamic";

const schema = z.object({
    teamId: z.string(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    weeks: z.number().int().min(1).max(8).default(2),
    seed: z.string().max(80).optional(),
    mode: z.enum(["preview", "draft", "publish"]).default("preview"),
});

/** Runs the rota engine on the server. mode=preview saves nothing. */
export const POST = route(async ({ req, user }) => generateRota(user, await parseBody(req, schema)), { roles: MANAGER_ROLES });
