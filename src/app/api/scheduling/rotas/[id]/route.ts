import { z } from "zod";
import { MANAGER_ROLES, parseBody, route } from "@/lib/api";
import { deleteRota, getRota, updateRota } from "@/services/scheduling/rotas";

export const dynamic = "force-dynamic";

const schema = z.object({
    /** The version the editor was looking at. A stale one is refused with 409. */
    version: z.number().int().optional(),
    assignments: z.record(z.string(), z.string().nullable()).optional(),
    comments: z.record(z.string(), z.string().max(500)).optional(),
    adhoc: z.record(z.string(), z.record(z.string(), z.boolean())).optional(),
});

export const GET = route<{ id: string }>(async ({ user, params }) => getRota(user, params.id));
export const PATCH = route<{ id: string }>(async ({ req, user, params }) => updateRota(user, params.id, await parseBody(req, schema)), { roles: MANAGER_ROLES });
export const DELETE = route<{ id: string }>(async ({ user, params }) => { await deleteRota(user, params.id); return { ok: true }; }, { roles: MANAGER_ROLES });
