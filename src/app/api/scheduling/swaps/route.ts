import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { listSwapRequests, requestSwap } from "@/services/scheduling/swaps";

export const dynamic = "force-dynamic";

const schema = z.object({ generationId: z.string(), kind: z.enum(["SHIFT", "WEEKEND"]).default("SHIFT"), targetMemberId: z.string(), reason: z.string().max(500).nullable().optional() });

export const GET = route(async ({ req, user }) => listSwapRequests(user, new URL(req.url).searchParams.get("teamId") ?? undefined));
export const POST = route(async ({ req, user }) => requestSwap(user, await parseBody(req, schema)), { status: 201 });
