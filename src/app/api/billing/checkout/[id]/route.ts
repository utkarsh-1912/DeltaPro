import { Role } from "@prisma/client";
import { route } from "@/lib/api";
import { confirmCheckout } from "@/services/billing";

export const dynamic = "force-dynamic";

/** Asked by the browser after paying, in case Paddle's webhook is late. */
export const POST = route<{ id: string }>(async ({ params }) => ({ state: await confirmCheckout(params.id) }), { roles: [Role.ADMIN] });
