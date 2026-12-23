import { z } from "zod";
import { parseBody, publicRoute } from "@/lib/api";
import { clientIp } from "@/server/rate-limit";
import { requestSignup } from "@/services/accounts";

export const dynamic = "force-dynamic";

const schema = z.object({
    name: z.string().trim().min(1).max(100),
    email: z.string().email().max(254).transform(e => e.toLowerCase().trim()),
    company: z.string().trim().min(2).max(100),
    region: z.object({
        country: z.string().length(2),
        currency: z.string().length(3).optional(),
        timezone: z.string().max(60).optional(),
        locale: z.string().max(35).optional(),
    }),
});

/**
 * Sign-up step 1: emails a confirmation link and creates nothing. Always answers the same way, so
 * emails can't be enumerated. The company and country travel inside the signed link. Disable with
 * AUTH_ALLOW_SIGNUP=false; restrict with AUTH_ALLOWED_DOMAINS.
 */
export const POST = publicRoute(async ({ req }) => {
    await requestSignup(await parseBody(req, schema), clientIp(req.headers));
    return { ok: true };
});
