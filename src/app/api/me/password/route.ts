import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { PASSWORD_MIN_LENGTH } from "@/lib/password";
import { changeOwnPassword } from "@/services/accounts";

export const dynamic = "force-dynamic";

const schema = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(PASSWORD_MIN_LENGTH).max(200) });

/** Change your own password. Every other session ends within minutes. */
export const POST = route(async ({ req, user }) => {
    const { currentPassword, newPassword } = await parseBody(req, schema);
    await changeOwnPassword(user.id, currentPassword, newPassword);
    return { ok: true };
});
