import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { updateProject } from "@/services/workspace";

export const dynamic = "force-dynamic";

const schema = z.object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().max(2000).nullable().optional(),
    teamId: z.string().nullable().optional(),
    ownerId: z.string().optional(),
}).strict();

/** Send only the fields that changed. */
export const PATCH = route<{ id: string }>(async ({ req, user, params }) => updateProject(user, params.id, await parseBody(req, schema)));
