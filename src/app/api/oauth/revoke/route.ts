import { publicRoute } from "@/lib/api";
import { answerOAuth, revokeRequest } from "@/services/oauth/tokens";

export const dynamic = "force-dynamic";

/** RFC 7009: an assistant gives up its access. */
export const POST = publicRoute(async ({ req }) => answerOAuth(req, revokeRequest));
