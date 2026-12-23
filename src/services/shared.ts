import { HttpError } from "@/lib/errors";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Db } from "@/lib/activity";
import type { PersonRef } from "@/integrations/events";
import { isCountry, isCurrency, isLocale, isTimezone, type Region } from "@/lib/region";

export const person = (u: { id: string; name: string | null; email: string | null } | null | undefined): PersonRef | null =>
    u ? { id: u.id, name: u.name, email: u.email } : null;

const PERSON = { id: true, name: true, email: true } as const;

/** Who can approve for this user: their manager, otherwise HR and admins. */
export async function approversFor(userId: string, db: Db = prisma): Promise<PersonRef[]> {
    const user = await db.user.findUnique({ where: { id: userId }, select: { manager: { select: PERSON } } });
    if (user?.manager) return [user.manager];
    return db.user.findMany({
        where: { role: { in: [Role.HR, Role.ADMIN] }, isActive: true, id: { not: userId } },
        select: PERSON,
        take: 10,
    });
}

export async function managerOf(userId: string, db: Db = prisma): Promise<PersonRef | null> {
    const user = await db.user.findUnique({ where: { id: userId }, select: { manager: { select: PERSON } } });
    return user?.manager ?? null;
}

/** A calendar day sent as yyyy-MM-dd, read as UTC midnight. */
export function parseDay(value: string): Date {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
    if (!d || Number.isNaN(d.getTime()) || ymd(d) !== value) throw new HttpError(400, `"${value.slice(0, 20)}" isn't a date. Write it as year-month-day, like 2027-01-31.`);
    return d;
}

export const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Checks whichever region settings are present. The browser suggests them, so nothing it sends is trusted. */
export function assertRegion(r: Partial<Region>) {
    if (r.country !== undefined && !isCountry(r.country)) throw new HttpError(400, "Choose a country from the list.");
    if (r.currency !== undefined && !isCurrency(r.currency)) throw new HttpError(400, "Choose a currency from the list.");
    if (r.timezone !== undefined && !isTimezone(r.timezone)) throw new HttpError(400, "Choose a time zone from the list.");
    if (r.locale !== undefined && !isLocale(r.locale)) throw new HttpError(400, "Choose a date and number format from the list.");
    const isWeekday = (n: number) => Number.isInteger(n) && n >= 0 && n <= 6;
    if (r.workDays !== undefined && (!r.workDays.length || !r.workDays.every(isWeekday) || new Set(r.workDays).size !== r.workDays.length)) throw new HttpError(400, "Choose at least one working day.");
    if (r.weekStart !== undefined && !isWeekday(r.weekStart)) throw new HttpError(400, "Choose the day your week starts.");
    if (r.weeklyHours !== undefined && !(r.weeklyHours > 0 && r.weeklyHours <= 168)) throw new HttpError(400, "Weekly hours must be between 1 and 168.");
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371000;
    const toRad = (x: number) => (x * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Ids sent by a client must point at people in the caller's organization. The foreign key alone
 * would accept anyone's, and then show their name.
 */
export async function assertPeople(ids: (string | null | undefined)[], db: Db = prisma) {
    const wanted = [...new Set(ids.filter((x): x is string => !!x))];
    if (wanted.length && (await db.user.count({ where: { id: { in: wanted } } })) !== wanted.length) throw new HttpError(400, "That person is not in your organization.");
}
