import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { rlsExtension, withRls } from "@/server/db/rls";
import { moneyExtension } from "@/server/db/money";
import { tenantExtension } from "@/server/db/tenant";

// Data tier. Only services, repositories and integrations import this module;
// scripts/check-layers.mjs fails the build if UI or API route code does.

const rootSingleton = () => {
    // One connection keeps the local test database, which shares a single session, from mixing up queries.
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.DATABASE_POOL_MAX) || 10 });
    const adapter = new PrismaPg(pool);
    // Row-level security makes every query a short transaction. The default wait for a free connection is
    // 2 seconds, which a busy page can exceed.
    return new PrismaClient({ adapter, transactionOptions: { maxWait: 15_000 } });
};

declare global {
    var prismaRoot: undefined | ReturnType<typeof rootSingleton>;
}

/** Unscoped client: auth adapter, migrations, and explicit cross-tenant system work only. */
export const rootPrisma = globalThis.prismaRoot ?? rootSingleton();
if (process.env.NODE_ENV !== "production") globalThis.prismaRoot = rootPrisma;

/** Tenant-scoped client used by the application. */
export const prisma = withRls(rootPrisma.$extends(rlsExtension).$extends(moneyExtension).$extends(tenantExtension), rootPrisma);

/** A client or interactive-transaction client of the scoped instance. */
export type Db = Omit<typeof prisma, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;
