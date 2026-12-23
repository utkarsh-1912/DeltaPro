import { z } from "zod";
import { MANAGER_ROLES, parseBody, route } from "@/lib/api";
import { createMember } from "@/services/scheduling/setup";

export const dynamic = "force-dynamic";

const schema = z.object({ name: z.string().trim().min(1).max(120), email: z.string().email(), teamId: z.string().nullable().optional(), fixedShiftId: z.string().nullable().optional() });

export const POST = route(async ({ req, user }) => createMember(user, await parseBody(req, schema)), { roles: MANAGER_ROLES, status: 201 });
