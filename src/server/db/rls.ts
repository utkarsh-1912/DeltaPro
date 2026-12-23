import { Prisma, type PrismaClient } from "@prisma/client";
import { currentOrgId } from "@/server/context";

/**
 * The second lock behind tenantExtension: Postgres itself hides other organizations' rows, from raw
 * SQL and joins too. With DATABASE_RLS=on, everything run for an organization goes through a
 * transaction that first switches to the deltapro_app role and names the organization. Both settings
 * end with the transaction, so a pooled connection never carries them to the next request.
 * It adds round trips to every query outside a transaction, so keep the app near the database.
 */
export const rlsOn = () => process.env.DATABASE_RLS === "on";

const enter = (db: Pick<PrismaClient, "$queryRaw">, orgId: string) =>
    db.$queryRaw`SELECT set_config('role', 'deltapro_app', true), set_config('app.org_id', ${orgId}, true)`;

/** Must be the first extension: only the innermost query can join a batch. */
export const rlsExtension = Prisma.defineExtension(client =>
    client.$extends({
        name: "row-level-security",
        query: {
            async $allOperations(params) {
                const { args, query } = params;
                const orgId = rlsOn() ? currentOrgId() : null;
                const inTransaction = !!(params as { __internalParams?: { transaction?: unknown } }).__internalParams?.transaction;
                if (!orgId || inTransaction) return query(args);
                const db = client as unknown as PrismaClient;
                return (await db.$transaction([enter(db, orgId), query(args) as Prisma.PrismaPromise<unknown>]))[1];
            },
        },
    }),
);

/** Opens the application's own transactions the same way. */
export function withRls<T extends object>(client: T, root: PrismaClient): T {
    return new Proxy(client, {
        get(target, key) {
            const value = Reflect.get(target, key, target);
            if (key !== "$transaction") return value;
            return async (work: unknown, options?: object) => {
                const run = value as (work: unknown, options?: object) => Promise<any>;
                const orgId = rlsOn() ? currentOrgId() : null;
                if (!orgId) return run.call(target, work, options);
                if (Array.isArray(work)) return (await run.call(target, [enter(root, orgId), ...work], options)).slice(1);
                return run.call(target, async (tx: PrismaClient) => {
                    await enter(tx, orgId);
                    return (work as (tx: PrismaClient) => unknown)(tx);
                }, options);
            };
        },
    });
}
