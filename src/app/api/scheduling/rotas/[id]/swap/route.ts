import { z } from "zod";
import { MANAGER_ROLES, parseBody, route } from "@/lib/api";
import { swap } from "@/services/scheduling/rotas";

export const dynamic = "force-dynamic";

const schema = z.object({ kind: z.enum(["SHIFT", "WEEKEND"]), memberId1: z.string(), memberId2: z.string() });

/** A manager swaps two people directly, without a request. */
export const POST = route<{ id: string }>(async ({ req, user, params }) => swap(user, params.id, await parseBody(req, schema)), { roles: MANAGER_ROLES });
