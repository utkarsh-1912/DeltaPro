import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { pageInput } from "@/lib/paging";
import { createLeaveRequest, listLeaveRequests } from "@/services/leave";

export const dynamic = "force-dynamic";

/** ?userId=… &current=1 for requests that are waiting or approved, latest dates first &cursor &limit */
export const GET = route(async ({ req, user }) => {
    const p = new URL(req.url).searchParams;
    return listLeaveRequests(user, p.get("userId"), { current: p.get("current") === "1" }, pageInput(req.url));
});

const schema = z.object({
    type: z.string().min(1).max(30), // a LeavePolicy code
    startDate: z.string(), // yyyy-MM-dd
    endDate: z.string(),
    reason: z.string().trim().max(1000).nullable().optional(),
    isHalfDay: z.boolean().optional(),
});

/** The server works out how many days the request uses. */
export const POST = route(async ({ req, user }) => createLeaveRequest(user, await parseBody(req, schema)), { status: 201 });
