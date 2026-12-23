import { Role } from "@prisma/client";
import { route } from "@/lib/api";
import { listPlugins } from "@/services/plugins";

export const dynamic = "force-dynamic";

export const GET = route(async ({ user, org }) => listPlugins(user, org), { roles: [Role.ADMIN] });
