import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { decidePending, getPending } from "@/services/pending-actions";
import { assertSameOrigin } from "@/services/oauth/origin";

export const dynamic = "force-dynamic";

export const GET = route<{ id: string }>(async ({ user, params }) => getPending(user, params.id));

/** Confirm or dismiss. Only the person it was prepared for, once. */
export const POST = route<{ id: string }>(async ({ req, user, params }) => {
    assertSameOrigin(req);
    return decidePending(user, params.id, (await parseBody(req, z.object({ confirm: z.boolean() }))).confirm);
});
