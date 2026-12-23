import { route } from "@/lib/api";
import { exportPersonalData } from "@/services/privacy";

export const dynamic = "force-dynamic";

/** Your own data as JSON. HR can pass ?userId= to answer a request on someone's behalf. */
export const GET = route(async ({ req, user }) => {
    const data = await exportPersonalData(user, new URL(req.url).searchParams.get("userId") ?? user.id);
    return new Response(JSON.stringify(data, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="deltapro-my-data.json"`, "Cache-Control": "no-store" } });
});
