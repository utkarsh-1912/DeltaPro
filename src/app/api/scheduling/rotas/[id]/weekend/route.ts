import { z } from "zod";
import { MANAGER_ROLES, parseBody, route } from "@/lib/api";
import { setWeekendCover } from "@/services/scheduling/rotas";

export const dynamic = "force-dynamic";

const schema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), memberId: z.string() });

export const POST = route<{ id: string }>(async ({ req, user, params }) => setWeekendCover(user, params.id, await parseBody(req, schema)), { roles: MANAGER_ROLES });
