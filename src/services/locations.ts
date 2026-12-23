import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/activity";
import { HttpError, isPeopleAdmin, type SessionUser } from "@/lib/api";
import { assertRegion } from "./shared";

export type LocationInput = { name: string; legalEntity?: string | null; country: string; currency: string; timezone: string; workDays: number[]; officeLat?: number | null; officeLng?: number | null; allowedRadius?: number };

function assertAllowed(actor: SessionUser) {
    if (!isPeopleAdmin(actor)) throw new HttpError(403, "Only HR or an admin can manage locations.");
}

function tidy(input: LocationInput) {
    assertRegion(input);
    if ((input.officeLat == null) !== (input.officeLng == null)) throw new HttpError(400, "Enter both the latitude and the longitude of the office.");
    return { name: input.name.trim(), legalEntity: input.legalEntity?.trim() || null, country: input.country, currency: input.currency, timezone: input.timezone, workDays: [...input.workDays].sort(), officeLat: input.officeLat ?? null, officeLng: input.officeLng ?? null, allowedRadius: input.allowedRadius };
}

/** Two locations can't share a name. */
async function named<T>(name: string, write: () => Promise<T>): Promise<T> {
    try {
        return await write();
    } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new HttpError(409, `You already have a location called ${name}. Choose another name.`);
        throw e;
    }
}

/** Every location with how many people are assigned to it. */
export async function listLocations() {
    const rows = await prisma.location.findMany({
        select: { id: true, name: true, legalEntity: true, country: true, currency: true, timezone: true, workDays: true, officeLat: true, officeLng: true, allowedRadius: true, _count: { select: { people: true } } },
        orderBy: { name: "asc" },
    });
    return rows.map(({ _count, ...l }) => ({ ...l, people: _count.people }));
}

export async function createLocation(actor: SessionUser, input: LocationInput) {
    assertAllowed(actor);
    const data = tidy(input);
    const location = await named(data.name, () => prisma.location.create({ data }));
    await audit(prisma, actor.id, "location.created", "Location", location.id, data);
    return location;
}

export async function updateLocation(actor: SessionUser, id: string, input: LocationInput) {
    assertAllowed(actor);
    const data = tidy(input);
    const { count } = await named(data.name, () => prisma.location.updateMany({ where: { id }, data }));
    if (!count) throw new HttpError(404, "This location was deleted.");
    await audit(prisma, actor.id, "location.updated", "Location", id, data);
    return prisma.location.findUniqueOrThrow({ where: { id } });
}

export async function deleteLocation(actor: SessionUser, id: string) {
    assertAllowed(actor);
    // One statement, so nobody can be assigned between the check and the delete.
    const { count } = await prisma.location.deleteMany({ where: { id, people: { none: {} } } });
    if (!count) {
        const people = await prisma.employeeProfile.count({ where: { locationId: id } });
        if (!people) throw new HttpError(404, "This location was already deleted.");
        throw new HttpError(409, `${people} ${people === 1 ? "person is" : "people are"} assigned to this location. Move them to another one first.`);
    }
    await audit(prisma, actor.id, "location.deleted", "Location", id);
}
