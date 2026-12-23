import { route } from "@/lib/api";
import { peopleOptions } from "@/services/users";

export const dynamic = "force-dynamic";

/** Everyone, for lists to choose a person from: id, name, email, image, isActive and managerId. */
export const GET = route(async ({ user }) => peopleOptions(user));
