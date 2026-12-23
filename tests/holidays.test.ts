import test from "node:test";
import assert from "node:assert/strict";
import { dbTest, makeOrg, status } from "./helpers";

test("holiday changes recount booked leave", dbTest, async t => {
    const { prisma } = await import("@/lib/prisma");
    const { addHolidays, deleteHoliday } = await import("@/services/holidays");
    const { createLeaveRequest } = await import("@/services/leave");
    const { users: { admin, ana }, inOrg } = await makeOrg("recount", { ana: {} });
    // The first Monday of next March, so the leave is in the future and in one year.
    const monday = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 2, 1));
    monday.setUTCDate(1 + ((8 - monday.getUTCDay()) % 7));
    const day = (plus: number) => new Date(+monday + plus * 86_400_000).toISOString().slice(0, 10);
    const request = await inOrg(() => createLeaveRequest(ana, { type: "VACATION", startDate: day(0), endDate: day(4), isHalfDay: false })) as { id: string };
    const now = async () => {
        const r = await prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } });
        const b = await prisma.leaveBalance.findUniqueOrThrow({ where: { userId_type_year: { userId: ana.id, type: "VACATION", year: monday.getUTCFullYear() } } });
        return { duration: r.duration, used: b.used, sum: b.used + b.available === b.total };
    };
    const holiday = (date: string) => prisma.holiday.findFirstOrThrow({ where: { date: new Date(date) } });

    await t.test("open leave changes length but no balance", () => inOrg(async () => {
        assert.equal((await addHolidays(admin, [{ date: day(1), name: "Founders day" }])).recounted, 1);
        assert.deepEqual(await now(), { duration: 4, used: 0, sum: true });
    }));

    await t.test("approved leave gives the day back, and the person is told", () => inOrg(async () => {
        await prisma.leaveRequest.update({ where: { id: request.id }, data: { status: "APPROVED" } });
        await prisma.leaveBalance.updateMany({ where: { userId: ana.id, type: "VACATION", year: monday.getUTCFullYear() }, data: { used: 4, available: { decrement: 4 } } });
        await addHolidays(admin, [{ date: day(2), name: "Extra day" }]);
        assert.deepEqual(await now(), { duration: 3, used: 3, sum: true });
        assert.equal(await prisma.notification.count({ where: { userId: ana.id, title: "Your leave was counted again" } }), 2);
    }));

    await t.test("deleting the holiday takes it again, once", () => inOrg(async () => {
        const { id } = await holiday(day(2));
        assert.equal((await deleteHoliday(admin, id)).recounted, 1);
        assert.deepEqual(await now(), { duration: 4, used: 4, sum: true });
        await assert.rejects(deleteHoliday(admin, id), status(404));
        assert.deepEqual(await now(), { duration: 4, used: 4, sum: true });
    }));

    await t.test("a holiday outside the leave, or one people choose, changes nothing", () => inOrg(async () => {
        assert.equal((await addHolidays(admin, [{ date: day(9), name: "Later" }, { date: day(3), name: "Optional", optional: true }])).recounted, 0);
        assert.equal((await now()).duration, 4);
    }));
});
