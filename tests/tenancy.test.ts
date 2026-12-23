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

    await t.test("an email changed by directory sync is unproven, so it can't claim a company domain", async () => {
        const { patchScimUser } = await import("@/integrations/scim-service");
        const { updateOrganization } = await import("@/services/organizations");
        const { admin } = a.users, victim = `victim-${a.org.id}.example`.toLowerCase();
        await a.inOrg(async () => {
            const set = (value: string, path = "userName") => patchScimUser(admin.id, { Operations: [{ op: "replace", path, value }] }, "scim:test");
            await set(admin.email);
            assert.ok((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).emailVerified, "the same address stays proven");
            await set(`Boss@${victim}`, 'emails[type eq "work"].value');
            const now = await prisma.user.findUniqueOrThrow({ where: { id: admin.id } });
            assert.deepEqual([now.email, now.emailVerified], [`boss@${victim}`, null]);
            await assert.rejects(updateOrganization(admin, a.org.id, { domain: victim, allowDomainJoin: true }), status(403));
        });
    });

    await t.test("two people added at once can't share the last seat", async () => {
        const { createEmployee } = await import("@/services/users");
        const c = await makeOrg("gamma");
        await rootPrisma.organization.update({ where: { id: c.org.id }, data: { seatLimit: 2 } });
        const added = await c.inOrg(() => Promise.allSettled(["x", "y", "z"].map(n => createEmployee(null, { email: `${n}@${c.org.id}.example`, name: n }))));
        assert.equal(added.filter(r => r.status === "fulfilled").length, 1);
        for (const r of added) if (r.status === "rejected") assert.equal(r.reason.status, 402);
        assert.equal(await rootPrisma.user.count({ where: { organizationId: c.org.id } }), 2);
    });

    await t.test("a paid plugin can't be used by hand after moving to a smaller plan", async () => {
        const { syncIntegrationById, testIntegrationById } = await import("@/integrations/manage");
        const { freshOrganization } = await import("@/services/organizations");
        const i = await b.inOrg(() => prisma.integration.create({ data: { provider: "bamboohr", name: "HR", config: {}, credentials: "", events: [] } }));
        await rootPrisma.organization.update({ where: { id: b.org.id }, data: { plan: "STARTER" } });
        await freshOrganization(b.org.id);
        await b.inOrg(async () => {
            await assert.rejects(syncIntegrationById(i.id), status(402));
            await assert.rejects(testIntegrationById(i.id), status(402));
        });
    });

    await t.test("a write that forgets its organization is stopped by the database", async () => {
        await assert.rejects(rootPrisma.team.create({ data: { name: "orphan" } }));
    });
    await rootPrisma.$disconnect();
});
