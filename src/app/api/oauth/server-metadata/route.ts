import { publicRoute } from "@/lib/api";
import { authorizationServerMetadata, metadataResponse } from "@/services/oauth/metadata";

export const dynamic = "force-dynamic";

/** Served at /.well-known/oauth-authorization-server. */
export const GET = publicRoute(async () => metadataResponse(authorizationServerMetadata()));
