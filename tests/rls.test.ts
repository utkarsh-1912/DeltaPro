import { dbTest, makeOrg } from "./helpers";
import test from "node:test";
import assert from "node:assert/strict";

// These use raw SQL, which the app's own filter never touches, so only the database can be hiding rows.
test("the database hides other organizations", dbTest, async t => {
    process.env.DATABASE_RLS = "on";
    t.after(() => { delete process.env.DATABASE_RLS; });
    const { prisma, rootPrisma } = await import("@/lib/prisma");
    const { TENANT_MODELS } = await import("@/server/db/tenant");
    const a = await makeOrg("rls-a", { sam: {} });
    const b = await makeOrg("rls-b", { kim: {} });
    const orgs = (rows: { organizationId: string }[]) => [...new Set(rows.map(r => r.organizationId))];

    await t.test("on its own, in a transaction and in a batch", async () => {
        const read = (db: any) => db.$queryRaw`SELECT "organizationId" FROM "User"` as Promise<{ organizationId: string }[]>;
        assert.deepEqual(orgs(await a.inOrg(() => read(prisma))), [a.org.id]);
        assert.deepEqual(orgs(await b.inOrg(() => prisma.$transaction(tx => read(tx)))), [b.org.id]);
        const [rows] = await a.inOrg(() => prisma.$transaction([prisma.$queryRaw<{ organizationId: string }[]>`SELECT "organizationId" FROM "User"`]));
        assert.deepEqual(orgs(rows), [a.org.id]);
    });

    await t.test("rows can't be changed or planted in another organization", async () => {
        assert.equal(await a.inOrg(() => prisma.$executeRaw`UPDATE "User" SET "name" = 'taken' WHERE "organizationId" = ${b.org.id}`), 0);
        await assert.rejects(a.inOrg(() => prisma.$executeRaw`INSERT INTO "Holiday" ("id", "organizationId", "date", "name") VALUES ('rls-planted', ${b.org.id}, now(), 'x')`), /row-level security/);
    });

    await t.test("the role and organization don't leak to the next query", async () => {
        await a.inOrg(() => prisma.user.count());
        const [now] = await rootPrisma.$queryRaw<{ role: string; org: string | null }[]>`SELECT current_user::text AS role, current_setting('app.org_id', true) AS org`;
        assert.notEqual(now.role, "deltapro_app");
        assert.ok(!now.org);
    });

    await t.test("every tenant table is covered", async () => {
        const rows = await rootPrisma.$queryRaw<{ t: string }[]>`SELECT p.tablename::text AS t FROM pg_policies p JOIN pg_class c ON c.relname = p.tablename WHERE p.policyname = 'tenant' AND c.relrowsecurity`;
        const covered = new Set(rows.map(r => r.t));
        assert.deepEqual([...TENANT_MODELS].filter(m => !covered.has(m)), []);
    });
});
