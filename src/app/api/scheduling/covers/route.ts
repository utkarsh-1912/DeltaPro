import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { listCovers, reportAbsence } from "@/services/scheduling/cover";

export const dynamic = "force-dynamic";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const schema = z.object({ memberId: z.string().optional(), startDate: day, endDate: day, reason: z.string().trim().max(300).nullable().optional() });

export const GET = route(async ({ user }) => listCovers(user));
/** Say that you, or someone on a team you lead, can't work some days. */
export const POST = route(async ({ req, user }) => reportAbsence(user, await parseBody(req, schema)), { status: 201 });
