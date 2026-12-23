import { z } from "zod";
import { Role } from "@prisma/client";
import { parseBody, route } from "@/lib/api";
import { erasePersonalData } from "@/services/privacy";

export const dynamic = "force-dynamic";

const schema = z.object({ userId: z.string(), confirmEmail: z.string() });

/** Permanently removes a deactivated person's personal data. Statutory records stay. */
export const POST = route(async ({ req, user }) => {
    const { userId, confirmEmail } = await parseBody(req, schema);
    await erasePersonalData(user, userId, confirmEmail);
    return { ok: true };
}, { roles: [Role.ADMIN] });
