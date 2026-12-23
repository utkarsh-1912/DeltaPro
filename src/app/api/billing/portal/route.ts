import { z } from "zod";
import { Role } from "@prisma/client";
import { parseBody, route } from "@/lib/api";
import { openPortal } from "@/services/billing";

export const dynamic = "force-dynamic";

const schema = z.object({ page: z.enum(["overview", "card", "cancel"]) });

/** A temporary link to the billing pages for invoices, the card and cancelling. */
export const POST = route(async ({ req, user }) => openPortal(user, (await parseBody(req, schema)).page), { roles: [Role.ADMIN] });
