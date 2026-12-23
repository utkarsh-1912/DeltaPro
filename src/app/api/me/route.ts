import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { updateOwnProfile } from "@/services/accounts";

export const dynamic = "force-dynamic";

const schema = z.object({ name: z.string().trim().min(2, "Use at least 2 characters.").max(100) });

/** Change your own display name. Email, role and manager are set by HR. */
export const PATCH = route(async ({ req, user }) => updateOwnProfile(user.id, await parseBody(req, schema)));
