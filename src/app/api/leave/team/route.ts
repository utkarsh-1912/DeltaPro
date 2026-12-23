import { z } from "zod";
import { route } from "@/lib/api";
import { teamCalendar } from "@/services/leave";

export const dynamic = "force-dynamic";

const query = z.object({ month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/).optional(), scope: z.enum(["team", "everyone"]).default("team") });

/** GET /api/leave/team[?month=2027-03&scope=everyone]: who is away, a month at a time. */
export const GET = route(async ({ req, user }) => {
    const { month, scope } = query.parse(Object.fromEntries(new URL(req.url).searchParams));
    return teamCalendar(user, { month, everyone: scope === "everyone" });
});
