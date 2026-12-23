import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { cancelCover, coverCandidates, offerCover, respondToOffer } from "@/services/scheduling/cover";

export const dynamic = "force-dynamic";

const schema = z.discriminatedUnion("action", [
    z.object({ action: z.literal("offer"), memberIds: z.array(z.string()).min(1).max(50) }),
    z.object({ action: z.literal("accept") }),
    z.object({ action: z.literal("decline") }),
    z.object({ action: z.literal("cancel") }),
]);

/** Ranked stand-ins, and who was ruled out and why. Managers only. */
export const GET = route<{ id: string }>(async ({ user, params }) => coverCandidates(user, params.id));

export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
    const body = await parseBody(req, schema);
    if (body.action === "offer") return offerCover(user, params.id, body.memberIds);
    if (body.action === "cancel") { await cancelCover(user, params.id); return { ok: true }; }
    return respondToOffer(user, params.id, body.action === "accept");
});
