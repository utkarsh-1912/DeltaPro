import { z } from "zod";
import { Role } from "@prisma/client";
import { parseBody, route } from "@/lib/api";
import { changeSubscription } from "@/services/billing";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({ plan: z.enum(["GROWTH", "ENTERPRISE"]), seats: z.number().int().min(1).max(100_000) });

/** Changes the seats or plan of the current subscription. */
export const PATCH = route(async ({ req, user, org }) => changeSubscription(user, org, await parseBody(req, schema)), { roles: [Role.ADMIN] });
