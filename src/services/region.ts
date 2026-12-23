import { prisma } from "@/lib/prisma";
import type { Db } from "@/lib/activity";
import { DEFAULT_REGION, regionOf, type Region } from "@/lib/region";
import { requireOrgId } from "@/server/context";
import { getOrganization } from "./organizations";
import { ymd } from "./shared";

const DAY_MS = 86400000;

/** The current organization's region. */
export async function orgRegion(): Promise<Region> {
    const org = await getOrganization(requireOrgId());
    return org ? regionOf(org) : DEFAULT_REGION;
}

export type PersonRegion = Region & { locationId: string | null };

/** Where each person works: their location's settings over the organization's, and their own time zone over both. */
export async function regionsForUsers(userIds: string[], db: Db = prisma): Promise<Map<string, PersonRegion>> {
    const org = await orgRegion();
    const profiles = await db.employeeProfile.findMany({
        where: { userId: { in: userIds } },
        select: { userId: true, timezone: true, location: { select: { id: true, country: true, currency: true, timezone: true, workDays: true } } },
    });
    const byUser = new Map(profiles.map(p => [p.userId, p]));
    return new Map(userIds.map(id => {
        const p = byUser.get(id), at = p?.location;
        const place = at ? { country: at.country, currency: at.currency, timezone: at.timezone, workDays: at.workDays } : {};
        return [id, { ...org, ...place, ...(p?.timezone ? { timezone: p.timezone } : {}), locationId: at?.id ?? null }];
    }));
}

export async function regionForUser(userId: string, db: Db = prisma): Promise<PersonRegion> {
    return (await regionsForUsers([userId], db)).get(userId)!;
}

/** Days between two UTC days (inclusive) that fall outside the working week or on a holiday, as yyyy-MM-dd. */
export function daysOff(workDays: number[], holidays: Set<string>, start: Date, end: Date): Set<string> {
    const off = new Set<string>();
    for (let t = start.getTime(); t <= end.getTime(); t += DAY_MS) {
        const d = new Date(t), day = ymd(d);
        if (!workDays.includes(d.getUTCDay()) || holidays.has(day)) off.add(day);
    }
    return off;
}

/** The days each person does not work. Optional holidays are still working days. */
export async function offDaysFor(userIds: string[], start: Date, end: Date, db: Db = prisma): Promise<Map<string, Set<string>>> {
    const [regions, holidays] = await Promise.all([
        regionsForUsers(userIds, db),
        db.holiday.findMany({ where: { optional: false, date: { gte: start, lte: end } }, select: { date: true, country: true } }),
    ]);
    return new Map([...regions].map(([id, r]) => [
        id,
        daysOff(r.workDays, new Set(holidays.filter(h => !h.country || h.country === r.country).map(h => ymd(h.date))), start, end),
    ]));
}

/** How many days this person would normally work between two UTC days, inclusive. */
export async function workingDaysFor(userId: string, start: Date, end: Date, db: Db = prisma): Promise<number> {
    if (end < start) return 0;
    const off = (await offDaysFor([userId], start, end, db)).get(userId)!;
    return Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1 - off.size;
}
