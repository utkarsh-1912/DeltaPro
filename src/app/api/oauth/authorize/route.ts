import { cookies } from "next/headers";
import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { decide, describeRequest, newBrowserSecret } from "@/services/oauth/authorize";
import { assertSameOrigin } from "@/services/oauth/origin";

export const dynamic = "force-dynamic";

const COOKIE = "deltapro_consent";

/** What the consent page shows. Changes nothing except a cookie that ties the answer to this browser. */
export const GET = route(async ({ req, user, org }) => {
    const jar = await cookies();
    const browser = jar.get(COOKIE)?.value || newBrowserSecret();
    const result = await describeRequest(user, org, new URL(req.url).searchParams, browser);
    jar.set(COOKIE, browser, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", maxAge: 3600, path: "/api/oauth/authorize" });
    return result;
});

const schema = z.object({ request: z.string().max(12_000), approve: z.boolean(), scopes: z.array(z.string().max(50)).max(20).default([]) });

/** The person's answer. Returns the address to send them back to. */
export const POST = route(async ({ req, user }) => {
    assertSameOrigin(req);
    return decide(user, (await cookies()).get(COOKIE)?.value, await parseBody(req, schema));
});
