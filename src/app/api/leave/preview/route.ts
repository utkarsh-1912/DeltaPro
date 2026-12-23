import { z } from "zod";
import { route } from "@/lib/api";
import { previewLeave } from "@/services/leave";

export const dynamic = "force-dynamic";

const query = z.object({ startDate: z.string(), endDate: z.string() });

/** GET /api/leave/preview?startDate&endDate: working days the dates would use, and the holidays among them. */
export const GET = route(async ({ req, user }) => previewLeave(user, query.parse(Object.fromEntries(new URL(req.url).searchParams))));
