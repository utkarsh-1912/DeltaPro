import { appOrigin, issuer, mcpResource } from "./origin";
import { BASIC_SCOPES, SCOPE_NAMES } from "./scopes";

/** RFC 9728: what the MCP server is and who issues tokens for it. Lists only the basic scopes, as the MCP specification asks. */
export const protectedResourceMetadata = () => ({
    resource: mcpResource(),
    authorization_servers: [issuer()],
    scopes_supported: BASIC_SCOPES,
    bearer_methods_supported: ["header"],
    resource_name: "DeltaPro",
    resource_documentation: `${appOrigin()}/guide`,
});

/** RFC 8414. */
export const authorizationServerMetadata = () => ({
    issuer: issuer(),
    authorization_endpoint: `${issuer()}/oauth/authorize`,
    token_endpoint: `${issuer()}/api/oauth/token`,
    revocation_endpoint: `${issuer()}/api/oauth/revoke`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: SCOPE_NAMES,
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
});

/** Public and the same for everyone, so any origin may read it. */
export const metadataResponse = (body: object) =>
    Response.json(body, { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300" } });
