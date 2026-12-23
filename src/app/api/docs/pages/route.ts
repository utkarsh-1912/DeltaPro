import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { createPage, searchPages } from "@/services/workspace";

export const dynamic = "force-dynamic";

/** ?q=… finds pages by title and text across every workspace. */
export const GET = route(async ({ req }) => searchPages(new URL(req.url).searchParams.get("q") ?? ""));

const schema = z.object({
    title: z.string().trim().min(1).max(200),
    content: z.string().max(200000).optional(),
    workspaceId: z.string(),
    parentId: z.string().nullable().optional(),
});

export const POST = route(async ({ req, user }) => createPage(user, await parseBody(req, schema)), { status: 201 });
