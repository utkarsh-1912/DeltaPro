import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { actOnSwap } from "@/services/scheduling/swaps";

export const dynamic = "force-dynamic";

const schema = z.object({ action: z.enum(["accept", "decline", "approve", "reject", "cancel"]), note: z.string().max(500).nullable().optional() });

export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
    const { action, note } = await parseBody(req, schema);
    return actOnSwap(user, params.id, action, note);
});
