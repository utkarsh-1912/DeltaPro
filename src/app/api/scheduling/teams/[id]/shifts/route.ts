import { z } from "zod";
import { MANAGER_ROLES, parseBody, route } from "@/lib/api";
import { createShift, reorderShifts } from "@/services/scheduling/setup";
import { shiftSchema } from "../../../shift-schema";

export const dynamic = "force-dynamic";

/** Add a shift to the team's rotation. */
export const POST = route<{ id: string }>(async ({ req, user, params }) => createShift(user, params.id, await parseBody(req, shiftSchema)), { roles: MANAGER_ROLES, status: 201 });

/** Set the rotation order: send every shift id once, first to last. */
export const PUT = route<{ id: string }>(async ({ req, user, params }) => {
    const { order } = await parseBody(req, z.object({ order: z.array(z.string()).min(1) }));
    await reorderShifts(user, params.id, order);
    return { ok: true };
}, { roles: MANAGER_ROLES });
