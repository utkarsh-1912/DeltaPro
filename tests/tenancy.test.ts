import test from "node:test";
import assert from "node:assert/strict";
import { dbTest, makeOrg, status } from "./helpers";

test("tenant isolation", dbTest, async t => {
    const { prisma, rootPrisma } = await import("@/lib/prisma");
    const { TENANT_MODELS } = await import("@/server/db/tenant");
    const { runAsSystem } = await import("@/server/context");
    const { updateEmployee } = await import("@/services/users");
    const { createTeam } = await import("@/services/scheduling/setup");
    const a = await makeOrg("alpha", { ann: {} });
    const b = await makeOrg("beta", { bob: {} });

    await t.test("every table with an organization is protected", async () => {
        const cols = await rootPrisma.$queryRaw<{ table_name: string; is_nullable: string }[]>`
            SELECT table_name, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'organizationId'`;
        for (const c of cols) {
            assert.ok(TENANT_MODELS.has(c.table_name), `${c.table_name} is missing from TENANT_MODELS`);
            if (c.table_name !== "User") assert.equal(c.is_nullable, "NO", c.table_name);
        }
        assert.equal(cols.length, TENANT_MODELS.size);
    });

    await t.test("no organization in context is an error on every table, not an unfiltered read", async () => {
        for (const m of TENANT_MODELS) {
            const model = (prisma as any)[m[0].toLowerCase() + m.slice(1)];
            await assert.rejects(Promise.resolve().then(() => model.findMany({ take: 1 })), /without an organization/, m);
        }
        assert.ok((await runAsSystem(() => prisma.user.findMany({ take: 1 }))).length);
    });

    await t.test("one organization can't read, change, delete or create in another", async () => {
        const bob = b.users.bob.id;
        await a.inOrg(async () => {
            assert.equal(await prisma.user.findUnique({ where: { id: bob } }), null);
            assert.equal(await prisma.user.count({ where: { OR: [{ id: bob }, { organizationId: b.org.id }] } }), 0);
            assert.equal((await prisma.user.updateMany({ where: { id: bob }, data: { name: "hacked" } })).count, 0);
            await assert.rejects(prisma.user.delete({ where: { id: bob } }));
            await assert.rejects(prisma.team.create({ data: { name: "x", organizationId: b.org.id } }), /another organization/);
            await assert.rejects(prisma.user.update({ where: { id: a.users.ann.id }, data: { organizationId: b.org.id } }), /another organization/);
        });
        assert.equal((await rootPrisma.user.findUniqueOrThrow({ where: { id: bob } })).name, "bob");
    });

    await t.test("ids of people elsewhere are refused as managers and leads", async () => {
        await a.inOrg(async () => {
            await assert.rejects(updateEmployee(a.users.admin, a.users.ann.id, { managerId: b.users.bob.id }), status(400));
            await assert.rejects(createTeam(a.users.admin, { name: "T", pmId: b.users.bob.id }), status(400));
        });
    });

    await t.test("a write that forgets its organization is stopped by the database", async () => {
        await assert.rejects(rootPrisma.team.create({ data: { name: "orphan" } }));
    });
    await rootPrisma.$disconnect();
});
