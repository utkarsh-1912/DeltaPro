import { HttpError, publicRoute } from "@/lib/api";
import { metadataResponse, protectedResourceMetadata } from "@/services/oauth/metadata";

export const dynamic = "force-dynamic";

/** Served at /.well-known/oauth-protected-resource, with and without the path of the MCP server. */
export const GET = publicRoute<{ path?: string[] }>(async ({ params }) => {
    if (params.path?.length && params.path.join("/") !== "api/mcp") throw new HttpError(404, "Not found");
    return metadataResponse(protectedResourceMetadata());
});
