import { PEOPLE_ADMIN_ROLES, parseBody, route } from "@/lib/api";
import { createLocation, listLocations } from "@/services/locations";
import { locationSchema } from "./schema";

export const dynamic = "force-dynamic";

/** Every signed-in member can read these: pickers across the app use them. */
export const GET = route(async () => listLocations());

export const POST = route(async ({ req, user }) => createLocation(user, await parseBody(req, locationSchema)), { roles: PEOPLE_ADMIN_ROLES, status: 201 });
