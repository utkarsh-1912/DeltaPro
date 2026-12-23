import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/activity";
import { HttpError, isPeopleAdmin, type SessionUser } from "@/lib/api";
import { isCountry } from "@/lib/region";
import { recountLeave } from "./leave";
import { orgRegion } from "./region";
import { parseDay } from "./shared";

/** A year's holidays. With a country, only those its people get: everyone's and that country's. */
export const listHolidays = (year: number, country?: string) =>
    prisma.holiday.findMany({
        where: { date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) }, ...(country ? { country: { in: ["", country] } } : {}) },
        orderBy: [{ date: "asc" }, { country: "asc" }],
    });

export type HolidayInput = { date: string; name: string; country?: string; optional?: boolean };

/** Adds holidays. One already on the same date for the same people is replaced. */
export async function addHolidays(actor: SessionUser, items: HolidayInput[]) {
    if (!isPeopleAdmin(actor)) throw new HttpError(403, "Only HR or an admin can manage holidays.");
    const rows = new Map<string, { date: Date; name: string; country: string; optional: boolean }>();
    for (const item of items) {
        const country = item.country ?? "";
        if (country && !isCountry(country)) throw new HttpError(400, "Choose a country from the list.");
        rows.set(`${item.date}|${country}`, { date: parseDay(item.date), name: item.name.trim(), country, optional: !!item.optional });
    }
    const data = [...rows.values()];
    const region = await orgRegion();
    const recounted = await prisma.$transaction(async tx => {
        await tx.holiday.deleteMany({ where: { OR: data.map(({ date, country }) => ({ date, country })) } });
        await tx.holiday.createMany({ data, skipDuplicates: true });
        await audit(tx, actor.id, "holidays.updated", "Holiday", "bulk", { count: data.length });
        return recountLeave(tx, actor, data.map(d => d.date), region);
    }, { timeout: 30_000 });
    return { saved: data.length, recounted };
}

export async function deleteHoliday(actor: SessionUser, id: string) {
    if (!isPeopleAdmin(actor)) throw new HttpError(403, "Only HR or an admin can manage holidays.");
    const holiday = await prisma.holiday.findUnique({ where: { id } });
    if (!holiday) throw new HttpError(404, "This holiday was already deleted.");
    const region = await orgRegion();
    return prisma.$transaction(async tx => {
        if (!(await tx.holiday.deleteMany({ where: { id } })).count) throw new HttpError(404, "This holiday was already deleted.");
        await audit(tx, actor.id, "holidays.deleted", "Holiday", id, { name: holiday.name, date: holiday.date.toISOString().slice(0, 10), country: holiday.country });
        return { recounted: await recountLeave(tx, actor, [holiday.date], region) };
    }, { timeout: 30_000 });
}
