import { route } from "@/lib/api";
import { revokeConnection } from "@/services/oauth/connections";

export const dynamic = "force-dynamic";

export const DELETE = route<{ id: string }>(async ({ user, params }) => revokeConnection(user, params.id));
