import { z } from "zod";
import { Role } from "@prisma/client";
import { parseBody, route } from "@/lib/api";
import { startCheckout } from "@/services/billing";

export const dynamic = "force-dynamic";

const schema = z.object({ plan: z.enum(["GROWTH", "ENTERPRISE"]), seats: z.number().int().min(1).max(100_000) });

/** Starts a payment for a new subscription. */
export const POST = route(async ({ req, user, org }) => startCheckout(user, org, await parseBody(req, schema)), { roles: [Role.ADMIN] });
