import { publicRoute } from "@/lib/api";
import { handleWebhook } from "@/services/billing";

export const dynamic = "force-dynamic";

/** Paddle's events. The signature covers the exact text sent, so the body is passed on unparsed. */
export const POST = publicRoute(async ({ req }) => handleWebhook(await req.text(), req.headers.get("paddle-signature")));
