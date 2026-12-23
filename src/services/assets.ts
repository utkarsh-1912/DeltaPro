import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/activity";
import { HttpError, isPeopleAdmin, type SessionUser } from "@/lib/api";
import { containsText, sortedBy, type PageInput } from "@/lib/paging";
import { assertAmount } from "./payroll-packs/money";
import { orgRegion } from "./region";

export const ASSET_CATEGORIES = ["LAPTOP", "MONITOR", "PHONE", "ACCESS_CARD", "HEADSET", "FURNITURE", "OTHER"] as const;
const assertAssetAdmin = (actor: SessionUser) => {
    if (!isPeopleAdmin(actor)) throw new HttpError(403, "Only HR or an admin can manage assets.");
};
const words = (status: string) => status.toLowerCase().replace("_", " ");

const byTag = sortedBy({ field: "tag", dir: "asc", kind: "text" });

/** HR and admins see the register; everyone else sees what is assigned to them. Counts and costs cover all of it, whatever the filters. */
export async function listAssets(actor: SessionUser, opts: { status?: string | null; q?: string | null } = {}, page: PageInput = {}) {
    const scope: Prisma.AssetWhereInput = isPeopleAdmin(actor) ? {} : { assignedToId: actor.id };
    const has = opts.q?.trim() ? containsText(opts.q.trim()) : null;
    const [{ items, nextCursor }, counts, costs] = await Promise.all([
        byTag.page(page, q => prisma.asset.findMany({
            where: { AND: [scope, opts.status ? { status: opts.status } : {}, has ? { OR: [{ name: has }, { tag: has }, { serialNumber: has }, { assignedTo: { name: has } }] } : {}, q.after] },
            include: { assignedTo: { select: { id: true, name: true, email: true, image: true } } },
            orderBy: q.orderBy,
            take: q.take,
        })),
        prisma.asset.groupBy({ by: ["status"], where: scope, _count: { _all: true } }),
        prisma.asset.groupBy({ by: ["currency"], where: { AND: [scope, { status: { not: "RETIRED" }, cost: { not: null }, currency: { not: null } }] }, _sum: { cost: true }, orderBy: { currency: "asc" } }),
    ]);
    return {
        items,
        nextCursor,
        counts: Object.fromEntries(counts.map(c => [c.status, c._count._all])) as Record<string, number>,
        costs: costs.map(c => ({ currency: c.currency!, amount: Number(c._sum.cost ?? 0) })),
    };
}

export async function getAsset(actor: SessionUser, id: string) {
    const asset = await prisma.asset.findUnique({ where: { id }, include: { assignedTo: { select: { id: true, name: true, email: true } }, events: { orderBy: { at: "desc" }, take: 50 } } });
    if (!asset) throw new HttpError(404, "Asset not found.");
    if (!isPeopleAdmin(actor) && asset.assignedToId !== actor.id) throw new HttpError(403, "You can only see equipment assigned to you.");
    return asset;
}

export type AssetInput = { tag?: string; name: string; category: string; serialNumber?: string | null; purchaseDate?: string | null; cost?: number | null; currency?: string | null; notes?: string | null };

async function nextTag(category: string) {
    const prefix = category.slice(0, 3).toUpperCase();
    const count = await prisma.asset.count({ where: { tag: { startsWith: `${prefix}-` } } });
    return `${prefix}-${String(count + 1).padStart(4, "0")}`;
}

/** A cost always carries its currency; without a cost there is none. */
async function costOf(cost: number | null | undefined, currency: string | null | undefined) {
    if (cost === null || cost === undefined) return { cost: null, currency: null };
    const code = currency ?? (await orgRegion()).currency;
    assertAmount(cost, code);
    return { cost, currency: code };
}

export async function createAsset(actor: SessionUser, input: AssetInput) {
    assertAssetAdmin(actor);
    const data = {
        tag: input.tag?.trim().toUpperCase() || (await nextTag(input.category)),
        name: input.name, category: input.category, serialNumber: input.serialNumber ?? null,
        purchaseDate: input.purchaseDate ? new Date(input.purchaseDate) : null, notes: input.notes ?? null,
        ...(await costOf(input.cost, input.currency)),
    };
    return prisma.$transaction(async tx => {
        const asset = await tx.asset.create({ data });
        await tx.assetEvent.create({ data: { assetId: asset.id, type: "CREATED", actorId: actor.id } });
        return asset;
    });
}

export async function updateAsset(actor: SessionUser, id: string, input: Partial<AssetInput> & { status?: "AVAILABLE" | "IN_REPAIR" | "RETIRED" }) {
    assertAssetAdmin(actor);
    const before = await prisma.asset.findUnique({ where: { id } });
    if (!before) throw new HttpError(404, "Asset not found.");
    const money = input.cost === undefined && input.currency === undefined ? {} : await costOf(input.cost === undefined ? before.cost : input.cost, input.currency ?? before.currency);
    await prisma.$transaction(async tx => {
        if (input.status && input.status !== before.status) {
            const { count } = await tx.asset.updateMany({ where: { id, status: before.status, assignedToId: null }, data: { status: input.status } });
            if (count === 0) throw new HttpError(409, before.assignedToId ? "Someone still has this. Record its return first." : "This asset was just changed by someone else. Refresh the page.");
            await tx.assetEvent.create({ data: { assetId: id, type: input.status === "IN_REPAIR" ? "REPAIR" : input.status === "RETIRED" ? "RETIRED" : "RETURNED", actorId: actor.id } });
        }
        await tx.asset.update({
            where: { id },
            data: {
                name: input.name, category: input.category, serialNumber: input.serialNumber, notes: input.notes, ...money,
                purchaseDate: input.purchaseDate === undefined ? undefined : input.purchaseDate ? new Date(input.purchaseDate) : null,
            },
        });
    });
    return prisma.asset.findUnique({ where: { id } });
}

export async function assignAsset(actor: SessionUser, id: string, userId: string, note?: string | null) {
    assertAssetAdmin(actor);
    const asset = await prisma.asset.findUnique({ where: { id } });
    if (!asset) throw new HttpError(404, "Asset not found.");
    if (asset.status !== "AVAILABLE") throw new HttpError(409, `This asset is ${words(asset.status)}.`);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, isActive: true } });
    if (!user?.isActive) throw new HttpError(400, "Choose someone who still works here.");
    await prisma.$transaction(async tx => {
        const { count } = await tx.asset.updateMany({ where: { id, status: "AVAILABLE" }, data: { status: "ASSIGNED", assignedToId: userId, assignedAt: new Date() } });
        if (count === 0) throw new HttpError(409, "This asset was just assigned or changed by someone else.");
        await tx.assetEvent.create({ data: { assetId: id, type: "ASSIGNED", userId, actorId: actor.id, note: note ?? null } });
        await notify(tx, userId, "Asset assigned", `${asset.name} (${asset.tag}) is now assigned to you.`, "info");
    });
    return prisma.asset.findUnique({ where: { id } });
}

export async function returnAsset(actor: SessionUser, id: string, note?: string | null) {
    if (!isPeopleAdmin(actor)) throw new HttpError(403, "Only HR or an admin can record returns.");
    const asset = await prisma.asset.findUnique({ where: { id } });
    if (!asset) throw new HttpError(404, "Asset not found.");
    await prisma.$transaction(async tx => {
        const { count } = await tx.asset.updateMany({ where: { id, status: "ASSIGNED", assignedToId: asset.assignedToId }, data: { status: "AVAILABLE", assignedToId: null, assignedAt: null } });
        if (count === 0) throw new HttpError(409, "This asset is not assigned.");
        await tx.assetEvent.create({ data: { assetId: id, type: "RETURNED", userId: asset.assignedToId, actorId: actor.id, note: note ?? null } });
    });
}

export const assetsHeldBy = (userId: string) => prisma.asset.findMany({ where: { assignedToId: userId, status: "ASSIGNED" } });
