import { z } from "zod";
import { MANAGER_ROLES, parseBody, route } from "@/lib/api";
import { settleSwap } from "@/services/scheduling/rotas";

export const dynamic = "force-dynamic";

const schema = z.object({ kind: z.enum(["SHIFT", "WEEKEND"]), index: z.number().int().min(0), settled: z.boolean() });

export const POST = route<{ id: string }>(async ({ req, user, params }) => settleSwap(user, params.id, await parseBody(req, schema)), { roles: MANAGER_ROLES });
