import { publicRoute } from "@/lib/api";
import { answerOAuth, tokenRequest } from "@/services/oauth/tokens";

export const dynamic = "force-dynamic";

/** Swaps a code or a refresh token for new tokens. Called by the assistant, not by a browser with a session. */
export const POST = publicRoute(async ({ req }) => answerOAuth(req, tokenRequest));
