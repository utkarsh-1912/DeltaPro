import { route } from "@/lib/api";
import { getBalances } from "@/services/leave";

export const dynamic = "force-dynamic";

/** GET /api/leave/balance[?year=2027&userId=…]. The year defaults to the organization's current one. */
export const GET = route(async ({ req, user }) => {
    const q = new URL(req.url).searchParams;
    return getBalances(user, q.get("userId") || user.id, Number.parseInt(q.get("year") ?? "", 10) || undefined);
});
