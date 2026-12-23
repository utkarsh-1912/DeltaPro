import { route } from "@/lib/api";
import { attendanceWeek } from "@/services/attendance-queries";

export const dynamic = "force-dynamic";

/** ?day=2027-01-05&userId=… One week of worked hours beside scheduled hours, in the person's timezone. Defaults to your current week. */
export const GET = route(async ({ req, user }) => {
    const p = new URL(req.url).searchParams;
    return attendanceWeek(user, p.get("userId"), p.get("day"));
});
