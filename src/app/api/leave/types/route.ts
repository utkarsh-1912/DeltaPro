import { route } from "@/lib/api";
import { myLeaveTypes } from "@/services/leave";

export const dynamic = "force-dynamic";

/** The kinds of leave the signed-in person can ask for, from the policies for their country. */
export const GET = route(async ({ user }) => myLeaveTypes(user));
