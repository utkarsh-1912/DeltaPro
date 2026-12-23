import { PEOPLE_ADMIN_ROLES, parseBody, route } from "@/lib/api";
import { deleteLocation, updateLocation } from "@/services/locations";
import { locationSchema } from "../schema";

export const dynamic = "force-dynamic";

export const PUT = route<{ id: string }>(async ({ req, user, params }) => updateLocation(user, params.id, await parseBody(req, locationSchema)), { roles: PEOPLE_ADMIN_ROLES });

/** Refused with 409 while people are assigned. */
export const DELETE = route<{ id: string }>(async ({ user, params }) => deleteLocation(user, params.id), { roles: PEOPLE_ADMIN_ROLES });
