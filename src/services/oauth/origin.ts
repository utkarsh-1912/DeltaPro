import { HttpError } from "@/lib/errors";
import { appBaseUrl } from "@/integrations/http";

export const appOrigin = () => new URL(appBaseUrl()).origin;

/** The one address tokens are issued by and for. */
export const issuer = () => appBaseUrl();
export const mcpResource = () => `${appBaseUrl()}/api/mcp`;
export const resourceMetadataUrl = () => `${appOrigin()}/.well-known/oauth-protected-resource${new URL(mcpResource()).pathname}`;

/** Scheme and host may be written in capitals. Everything else must match. */
export function isOurResource(value: string | null | undefined): boolean {
    if (!value || value.includes("#")) return false;
    try { return new URL(value).href === new URL(mcpResource()).href; } catch { return false; }
}

/**
 * For the few requests that hand out access or carry out a change: they must come from a page of
 * ours, in a form another site can't send. The session cookie alone is not enough.
 */
export function assertSameOrigin(req: Request) {
    const site = req.headers.get("sec-fetch-site");
    const json = /^application\/json\b/i.test(req.headers.get("content-type") ?? "");
    if (req.headers.get("origin") !== appOrigin() || (site && site !== "same-origin") || !json) {
        throw new HttpError(403, "This has to be done from DeltaPro itself. Open the page again and retry.");
    }
}
