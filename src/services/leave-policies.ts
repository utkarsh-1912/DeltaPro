import { Prisma, type LeavePolicy } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit, type Db } from "@/lib/activity";
import { HttpError, isPeopleAdmin, type SessionUser } from "@/lib/api";
import { isCountry, localNow } from "@/lib/region";
import { orgRegion, regionForUser, regionsForUsers } from "./region";

// ---------- Which rules apply ----------

/** The leave a country's people get. Its own rule replaces the everyone rule with the same code, even to switch it off. */
export function effectivePolicies<P extends Pick<LeavePolicy, "code" | "country" | "active" | "name">>(all: P[], country: string): P[] {
    const byCode = new Map<string, P>();
    for (const p of all) if (p.country === country || (p.country === "" && !byCode.has(p.code))) byCode.set(p.code, p);
    return [...byCode.values()].filter(p => p.active).sort((a, b) => a.name.localeCompare(b.name));
}

export async function policiesForUser(userId: string, db: Db = prisma) {
    const { country } = await regionForUser(userId, db);
    return effectivePolicies(await db.leavePolicy.findMany(), country);
}

/** Turns stored codes into the names people know, including types that have been switched off. */
export async function leaveNames(userIds: string[], db: Db = prisma): Promise<(userId: string, code: string) => string> {
    const regions = await regionsForUsers([...new Set(userIds)], db);
    const policies = await db.leavePolicy.findMany({ select: { code: true, country: true, name: true } });
    return (userId, code) => {
        const rules = policies.filter(p => p.code === code);
        const rule = rules.find(p => p.country === regions.get(userId)?.country) ?? rules.find(p => !p.country) ?? rules[0];
        return rule?.name ?? code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, " ");
    };
}

// ---------- Balances ----------

/** A year's allowance: the policy's days plus whatever may be carried over from last year. */
export const entitlement = (p: Pick<LeavePolicy, "days" | "carryOverDays">, unusedLastYear: number) => p.days + Math.max(0, Math.min(p.carryOverDays, unusedLastYear));

/** The year it is now where the organization is. */
export const currentLeaveYear = async () => Number(localNow((await orgRegion()).timezone).day.slice(0, 4));

export type Shortfall = { userId: string; name: string; leave: string; used: number; total: number };

/**
 * Brings balances in line with the policies: creates missing ones and corrects totals after a policy,
 * location or carry-over change. Past years are history and stay as they are. Unused days are added
 * only once last year is over, because until then they can still be taken.
 *
 * A change that would leave someone with less than nothing is not made. Those people are returned, and
 * `allowNegative` makes the change anyway.
 */
export async function syncBalances(db: Db, year: number, opts: { userIds?: string[]; allowNegative?: boolean; create?: boolean } = {}): Promise<Shortfall[]> {
    const now = await currentLeaveYear();
    if (year < now) return [];
    const people = await db.user.findMany({ where: opts.userIds ? { id: { in: opts.userIds } } : { isActive: true }, select: { id: true, name: true, email: true } });
    const mine = opts.userIds ? { userId: { in: opts.userIds } } : {};
    const policies = await db.leavePolicy.findMany();
    const regions = await regionsForUsers(people.map(p => p.id), db);
    const rows = new Map((await db.leaveBalance.findMany({ where: { ...mine, year } })).map(b => [`${b.userId}|${b.type}`, b]));
    const last = new Map(year === now ? (await db.leaveBalance.findMany({ where: { ...mine, year: year - 1 } })).map(b => [`${b.userId}|${b.type}`, b.available]) : []);

    const missing: Prisma.LeaveBalanceCreateManyInput[] = [];
    const changes = new Map<string, { from: number; to: number; ids: string[] }>();
    const short: Shortfall[] = [];
    for (const person of people) {
        for (const policy of effectivePolicies(policies, regions.get(person.id)!.country)) {
            if (!policy.paid) continue;
            const key = `${person.id}|${policy.code}`;
            const total = entitlement(policy, last.get(key) ?? 0);
            const row = rows.get(key);
            if (!row) missing.push({ userId: person.id, type: policy.code, year, total, available: total, used: 0 });
            else if (row.total !== total) {
                const change = total - row.total;
                if (change < 0 && row.available + change < 0) {
                    short.push({ userId: person.id, name: person.name ?? person.email ?? "Someone", leave: policy.name, used: row.used, total });
                    if (!opts.allowNegative) continue;
                }
                const group = `${row.total}|${total}`;
                changes.set(group, { from: row.total, to: total, ids: [...(changes.get(group)?.ids ?? []), row.id] });
            }
        }
    }
    if (missing.length && opts.create !== false) await db.leaveBalance.createMany({ data: missing, skipDuplicates: true });
    for (const { from, to, ids } of changes.values()) {
        // Conditional on the old total, so two of these at once apply the difference once.
        await db.leaveBalance.updateMany({
            where: { id: { in: ids }, total: from, ...(to < from && !opts.allowNegative ? { available: { gte: from - to } } : {}) },
            data: { total: to, available: { increment: to - from } },
        });
    }
    return short;
}

// ---------- Editing ----------

export type PolicyInput = { name: string; days: number; paid: boolean; carryOverDays: number; active: boolean };

function assertAllowed(actor: SessionUser) {
    if (!isPeopleAdmin(actor)) throw new HttpError(403, "Only HR or an admin can manage leave policies.");
}

/** Unpaid leave has no allowance, so it has nothing to count or carry over. */
function tidy({ name, days, paid, carryOverDays, active }: PolicyInput): PolicyInput {
    const valid = (n: number) => n >= 0 && n <= 366 && Number.isInteger(n * 2);
    if (!valid(days) || !valid(carryOverDays)) throw new HttpError(400, "Days must be between 0 and 366, in whole or half days.");
    return { name: name.trim(), paid, active, days: paid ? days : 0, carryOverDays: paid ? carryOverDays : 0 };
}

const codeFrom = (name: string) => name.normalize("NFKD").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30);

/** Saves a rule and everyone's balances together, or neither. */
async function change<T>(allowNegative: boolean, write: (tx: Db) => Promise<T>): Promise<T> {
    const year = await currentLeaveYear();
    return prisma.$transaction(async tx => {
        const result = await write(tx);
        const shortfall = [...await syncBalances(tx, year, { allowNegative }), ...await syncBalances(tx, year + 1, { allowNegative, create: false })];
        if (shortfall.length && !allowNegative) {
            const people = new Set(shortfall.map(s => s.userId)).size;
            throw new HttpError(409, `${people} ${people === 1 ? "person has" : "people have"} already used more than the new allowance.`, { shortfall });
        }
        return result;
    }, { timeout: 30_000 });
}

export async function listPolicies(actor: SessionUser) {
    assertAllowed(actor);
    return prisma.leavePolicy.findMany({ select: { id: true, country: true, code: true, name: true, days: true, paid: true, carryOverDays: true, active: true }, orderBy: [{ name: "asc" }, { country: "asc" }] });
}

/** A new kind of leave, or with `code` a country's own rule for an existing kind. */
export async function createPolicy(actor: SessionUser, input: PolicyInput & { country: string; code?: string; allowNegative?: boolean }) {
    assertAllowed(actor);
    if (input.country && !isCountry(input.country)) throw new HttpError(400, "Choose a country from the list.");
    const data = tidy(input);
    const existing = await prisma.leavePolicy.findMany({ select: { code: true, country: true } });
    const taken = new Set(existing.map(p => p.code));
    let code = input.code;
    if (code) {
        if (!taken.has(code)) throw new HttpError(404, "This kind of leave no longer exists.");
    } else {
        code = codeFrom(data.name);
        // Names in other scripts may leave nothing to make a code from.
        if (!code) for (let n = taken.size + 1; taken.has((code = `LEAVE_${n}`)); n++);
        if (taken.has(code)) throw new HttpError(409, `You already have a kind of leave like ${data.name}. Edit it, or add a country rule to it.`);
    }
    try {
        return await change(!!input.allowNegative, async tx => {
            const policy = await tx.leavePolicy.create({ data: { ...data, country: input.country, code: code! } });
            await audit(tx, actor.id, "leave_policy.created", "LeavePolicy", policy.id, { ...data, country: input.country, code: code! });
            return policy;
        });
    } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new HttpError(409, "There is already a rule for this leave in this country. Edit that one.");
        throw e;
    }
}

export async function updatePolicy(actor: SessionUser, id: string, input: PolicyInput & { allowNegative?: boolean }) {
    assertAllowed(actor);
    const data = tidy(input);
    return change(!!input.allowNegative, async tx => {
        const before = await tx.leavePolicy.findUnique({ where: { id } });
        if (!before) throw new HttpError(404, "This rule was deleted.");
        const policy = await tx.leavePolicy.update({ where: { id }, data });
        await audit(tx, actor.id, "leave_policy.updated", "LeavePolicy", id, { code: before.code, country: before.country, from: { days: before.days, paid: before.paid, carryOverDays: before.carryOverDays, active: before.active }, to: data, allowNegative: !!input.allowNegative });
        return policy;
    });
}

/** Deletes a country rule, or a kind of leave nobody has ever asked for. */
export async function deletePolicy(actor: SessionUser, id: string, allowNegative = false) {
    assertAllowed(actor);
    await change(allowNegative, async tx => {
        const policy = await tx.leavePolicy.findUnique({ where: { id } });
        if (!policy) throw new HttpError(404, "This rule was already deleted.");
        const others = await tx.leavePolicy.count({ where: { code: policy.code, id: { not: id } } });
        if (!others && (await tx.leaveRequest.count({ where: { type: policy.code } }))) throw new HttpError(409, `People have requested ${policy.name}, so its history has to stay. Turn it off instead.`);
        await tx.leavePolicy.delete({ where: { id } });
        await audit(tx, actor.id, "leave_policy.deleted", "LeavePolicy", id, { code: policy.code, country: policy.country, name: policy.name });
    });
}
