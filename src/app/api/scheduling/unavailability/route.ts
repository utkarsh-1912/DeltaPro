import { z } from "zod";
import { MANAGER_ROLES, parseBody, route } from "@/lib/api";
import { addUnavailability } from "@/services/scheduling/setup";

export const dynamic = "force-dynamic";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const schema = z.object({ memberId: z.string(), startDate: date, endDate: date, type: z.string().trim().min(1).max(40) });

/** Rota-only time off for people without a login, or blocks that are not leave (training, travel). */
export const POST = route(async ({ req, user }) => addUnavailability(user, await parseBody(req, schema)), { roles: MANAGER_ROLES, status: 201 });
