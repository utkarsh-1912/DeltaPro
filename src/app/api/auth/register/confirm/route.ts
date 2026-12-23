import { z } from "zod";
import { parseBody, publicRoute } from "@/lib/api";
import { PASSWORD_MIN_LENGTH } from "@/lib/password";
import { clientIp } from "@/server/rate-limit";
import { completeSignup } from "@/services/accounts";

export const dynamic = "force-dynamic";

const schema = z.object({
    token: z.string().min(20).max(3000),
    password: z.string().min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`).max(200),
});

/**
 * Sign-up step 2, from the emailed link. Joins the organization that has claimed the email domain
 * (if it allows domain join), otherwise creates one on the Starter plan with this person as ADMIN.
 */
export const POST = publicRoute(async ({ req }) => {
    const { token, password } = await parseBody(req, schema);
    return Response.json(await completeSignup(token, password, clientIp(req.headers)), { status: 201 });
});
