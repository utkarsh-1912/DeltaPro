import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { pageInput } from "@/lib/paging";
import { clockIn } from "@/services/attendance";
import { listPersonLogs, listTeamLogs } from "@/services/attendance-queries";

export const dynamic = 'force-dynamic';

function parseDate(v: string | null): Date | null {
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * GET /api/attendance
 *   ?startDate&endDate   own logs in range (or ?userId= for a report / anyone for HR/ADMIN)
 *   ?team=true           every log the caller may see (self, reports, or all) without coordinates, each with the person's timezone; default last 7 days
 *   &cursor &limit       the next page: { logs, nextCursor }
 */
export const GET = route(async ({ req, user }) => {
    const { searchParams } = new URL(req.url);
    const range = { start: parseDate(searchParams.get("startDate")), end: parseDate(searchParams.get("endDate")) };
    if (searchParams.get("team") === "true") return listTeamLogs(user, range, pageInput(req.url));
    return listPersonLogs(user, searchParams.get("userId"), range, pageInput(req.url));
});

const clockInSchema = z.object({
    isWfh: z.boolean().optional(),
    latitude: z.number().nullable().optional(),
    longitude: z.number().nullable().optional(),
    accuracy: z.number().nullable().optional(),
});

/** Clock in. The server sets the time and, when the office check is on, compares the location with the office. */
export const POST = route(async ({ req, user }) => {
    const body = await parseBody(req, clockInSchema);
    return Response.json(await clockIn(user, body), { status: 201 });
});
