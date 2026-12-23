import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { addDevice, pushKey, removeDevice } from "@/services/push";

export const dynamic = "force-dynamic";

const endpoint = z.string().url().max(1000);
const device = z.object({ endpoint, keys: z.object({ p256dh: z.string().regex(/^[\w-]{80,100}=*$/), auth: z.string().regex(/^[\w-]{16,32}=*$/) }) });

/** The key a browser subscribes with, or null when push is off. */
export const GET = route(async () => ({ key: pushKey() }));

/** Turns on notifications for the browser that sends this. */
export const POST = route(async ({ req, user }) => addDevice(user, await parseBody(req, device)));

export const DELETE = route(async ({ req, user }) => removeDevice(user, (await parseBody(req, z.object({ endpoint }))).endpoint));
