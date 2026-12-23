import { z } from "zod";
import { Role } from "@prisma/client";
import { parseBody, route } from "@/lib/api";
import { changePlugin, getPlugin, installPlugin, removePlugin } from "@/services/plugins";

export const dynamic = "force-dynamic";

const admin = { roles: [Role.ADMIN] };
const digest = z.string().length(64);

export const GET = route<{ key: string }>(async ({ user, org, params }) => getPlugin(user, org, params.key), admin);

const install = z.object({
    /** Of the manifest that was shown. */
    digest,
    name: z.string().trim().max(100).optional(),
    config: z.record(z.any()).default({}),
    credentials: z.record(z.any()).default({}),
    events: z.array(z.string()).max(50).optional(),
});
export const POST = route<{ key: string }>(async ({ req, user, org, params }) => installPlugin(user, org, params.key, await parseBody(req, install)), { ...admin, status: 201 });

const change = z.discriminatedUnion("action", [
    z.object({ action: z.literal("pause") }),
    z.object({ action: z.literal("resume") }),
    z.object({ action: z.literal("agree"), digest }),
]);
export const PATCH = route<{ key: string }>(async ({ req, user, org, params }) => changePlugin(user, org, params.key, await parseBody(req, change)), admin);

export const DELETE = route<{ key: string }>(async ({ user, params }) => removePlugin(user, params.key), admin);
