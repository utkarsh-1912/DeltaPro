import { HttpError, route } from "@/lib/api";
import { insights } from "@/services/scheduling/insights";

export const dynamic = "force-dynamic";

/** Fairness and history for a team over the last N months (default 3). */
export const GET = route(async ({ req, user }) => {
    const q = new URL(req.url).searchParams;
    const teamId = q.get("teamId");
    if (!teamId) throw new HttpError(400, "teamId is required.");
    return insights(user, teamId, Math.min(24, Math.max(1, Number(q.get("months")) || 3)));
});
