import { z } from "zod";
import { HttpError, isManager, parseBody, route } from "@/lib/api";
import { pageInput } from "@/lib/paging";
import { listRegularizations } from "@/services/attendance-queries";
import { REGULARIZATION_TYPES, createRegularization, decideRegularization } from "@/services/attendance";

export const dynamic = 'force-dynamic';

/** ?userId=… for one person &waiting=1 for those the caller has still to decide &cursor &limit */
export const GET = route(async ({ req, user }) => {
    const p = new URL(req.url).searchParams;
    return listRegularizations(user, { userId: p.get("userId"), waiting: p.get("waiting") === "1" }, pageInput(req.url));
});

const createSchema = z.object({
    type: z.enum(REGULARIZATION_TYPES),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    reason: z.string().trim().min(3, "Give a reason for the correction.").max(1000),
});

/** Ask for a correction. date and time are what the person's own clock showed; for FULL_DAY, time is when they started. */
export const POST = route(async ({ req, user }) => {
    const body = await parseBody(req, createSchema);
    return Response.json(await createRegularization(user, body), { status: 201 });
});

const decideSchema = z.object({ id: z.string(), status: z.enum(["APPROVED", "REJECTED"]) });

export const PATCH = route(async ({ req, user }) => {
    if (!isManager(user)) throw new HttpError(403, "Only a manager, HR or an admin can decide corrections.");
    const { id, status } = await parseBody(req, decideSchema);
    return decideRegularization(user, id, status);
});
