import { z } from "zod";
import { PEOPLE_ADMIN_ROLES, parseBody, route } from "@/lib/api";
import { addHolidays, listHolidays } from "@/services/holidays";

export const dynamic = "force-dynamic";

const year = z.coerce.number().int().min(1970).max(2200);

/** GET /api/holidays[?year=2027&country=BR]: a year's holidays, or only those people in one country get. */
export const GET = route(async ({ req }) => {
    const q = new URL(req.url).searchParams;
    return listHolidays(year.catch(new Date().getUTCFullYear()).parse(q.get("year")), q.get("country") || undefined);
});

const schema = z.object({
    holidays: z.array(z.object({
        date: z.string(),
        name: z.string().trim().min(1).max(100),
        country: z.string().max(2).optional(), // "" or missing = everyone
        optional: z.boolean().optional(),
    })).min(1).max(200),
});

/** Adds holidays. One already on the same date for the same people is replaced. */
export const POST = route(async ({ req, user }) => addHolidays(user, (await parseBody(req, schema)).holidays), { roles: PEOPLE_ADMIN_ROLES, status: 201 });
