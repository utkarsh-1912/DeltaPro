import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { pageInput } from "@/lib/paging";
import { FEEDBACK_VIEWS, giveFeedback, listFeedback } from "@/services/performance";

export const dynamic = "force-dynamic";

/** ?view=all (default), to (me) or from (me) &cursor &limit */
export const GET = route(async ({ req, user }) => {
    const view = z.enum(FEEDBACK_VIEWS).parse(new URL(req.url).searchParams.get("view") ?? "all");
    return listFeedback(user, view, pageInput(req.url));
}, { feature: "performance" });

const schema = z.object({
    toId: z.string(),
    body: z.string().trim().min(3).max(2000),
    kind: z.enum(["PRAISE", "CONSTRUCTIVE"]).optional(),
    visibility: z.enum(["PRIVATE", "PUBLIC"]).optional(),
});

export const POST = route(async ({ req, user }) => Response.json(await giveFeedback(user, await parseBody(req, schema)), { status: 201 }), { feature: "performance" });
