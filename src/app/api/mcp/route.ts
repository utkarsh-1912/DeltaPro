import { publicRoute } from "@/lib/api";
import { handleMcp } from "@/services/mcp/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Model Context Protocol server for outside AI assistants. Every request carries its own access token. */
export const POST = publicRoute(async ({ req }) => handleMcp(req));

const notAllowed = () => Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Use POST." } }, { status: 405, headers: { Allow: "POST" } });
export const GET = notAllowed;
export const DELETE = notAllowed;
