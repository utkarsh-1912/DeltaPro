import test from "node:test";
import assert from "node:assert/strict";
import { dbTest, makeOrg, status } from "./helpers";
import { localNow } from "@/lib/region";

test("local days, weeks and exceptions", async () => {
    const { dailyMinutes, zonedInstant } = await import("@/services/attendance");
    const { dayExceptions, weekOf } = await import("@/services/attendance-queries");
    const at = (day: string, minute: number, tz: string) => zonedInstant(day, minute, tz).toISOString();
    assert.equal(at("2027-01-05", 540, "Asia/Kolkata"), "2027-01-05T03:30:00.000Z");
    assert.equal(at("2027-01-05", 0, "Pacific/Auckland"), "2027-01-04T11:00:00.000Z");
    // Clocks go forward at 02:00 in New York and 01:00 in London on these days.
    assert.equal(at("2027-03-14", 0, "America/New_York"), "2027-03-14T05:00:00.000Z");
    assert.equal(at("2027-03-14", 720, "America/New_York"), "2027-03-14T16:00:00.000Z");
    assert.equal(at("2027-03-28", 540, "Europe/London"), "2027-03-28T08:00:00.000Z");

    assert.deepEqual([1, 0, 6].map(start => weekOf("2027-01-06", start)[0]), ["2027-01-04", "2027-01-03", "2027-01-02"]);
    assert.equal(weekOf("2027-01-06", 1)[6], "2027-01-10");
    assert.equal(dailyMinutes({ weeklyHours: 35, workDays: [1, 2, 3, 4, 5] }), 420);

    const nine = new Date("2027-01-05T09:00:00Z");
    const day = { past: true, scheduledMinutes: 480, workedMinutes: 480, shiftStart: nine, firstLogin: nine, autoClosed: false };
    assert.deepEqual(dayExceptions(day), []);
    assert.deepEqual(dayExceptions({ ...day, firstLogin: null, workedMinutes: 0 }), ["MISSED"]);
    assert.deepEqual(dayExceptions({ ...day, past: false, firstLogin: null, workedMinutes: 0 }), [], "today isn't missed yet");
    assert.deepEqual(dayExceptions({ ...day, firstLogin: new Date("2027-01-05T09:15:00Z") }), [], "15 minutes is on time");
    assert.deepEqual(dayExceptions({ ...day, firstLogin: new Date("2027-01-05T09:16:00Z"), workedMinutes: 449 }), ["LATE", "SHORT"]);
    assert.deepEqual(dayExceptions({ ...day, scheduledMinutes: 0, shiftStart: null, autoClosed: true }), ["EXTRA", "AUTO_CLOSED"]);
});

test("clocking in, the office check and corrections", dbTest, async t => {
    const { prisma, rootPrisma: root } = await import("@/lib/prisma");
    const A = await import("@/services/attendance");
    const Q = await import("@/services/attendance-queries");
    const { updateEmployee } = await import("@/services/users");
    const { users, inOrg } = await makeOrg("attend", { lead: { role: "PM" }, ann: { manager: "lead" }, bob: {} });
    const { admin, lead, ann, bob } = users;
    const zone = "Asia/Kolkata";

    await t.test("a double click opens one session and closes it once", () => inOrg(async () => {
        const r = await Promise.allSettled([A.clockIn(ann, {}), A.clockIn(ann, {})]);
        assert.equal(r.filter(x => x.status === "fulfilled").length, 1);
        assert.equal((r.find(x => x.status === "rejected") as any).reason.status, 409);
        const open = await prisma.attendanceLog.findFirstOrThrow({ where: { userId: ann.id } });
        await assert.rejects(A.clockOut(bob, open.id, {}), status(403));
        const out = await Promise.allSettled([A.clockOut(ann, open.id, {}), A.clockOut(ann, open.id, {})]);
        assert.equal(out.filter(x => x.status === "fulfilled").length, 1);
        await prisma.attendanceLog.deleteMany({ where: { userId: ann.id } });
    }));

    await t.test("the office check needs a location, then a position", () => inOrg(async () => {
        await assert.rejects(Q.updateAttendanceSettings(admin, { geofencingEnabled: true }), status(400));
        await assert.rejects(Q.updateAttendanceSettings(admin, { officeLat: 51.5 }), status(400));
        await Q.updateAttendanceSettings(admin, { geofencingEnabled: true, officeLat: 51.5, officeLng: -0.12 });
        await assert.rejects(Q.updateAttendanceSettings(admin, { officeLat: null, officeLng: null }), status(400));
        await assert.rejects(A.clockIn(bob, {}), status(400));
        await assert.rejects(A.clockIn(bob, { latitude: 48.85, longitude: 2.35, accuracy: 10 }), status(422));
        const log = await A.clockIn(bob, { latitude: 51.5, longitude: -0.12, accuracy: 10 });
        await assert.rejects(A.clockOut(bob, log.id, { latitude: 51.5, longitude: -0.12, reason: "OUT_OF_RANGE" }), status(409));
        await A.clockOut(bob, log.id, {});
        const remote = await A.clockIn(bob, { isWfh: true, latitude: 1, longitude: 1 });
        assert.equal(remote.latitude, null, "a remote position is never stored");
        await A.clockOut(bob, remote.id, {});
        await Q.updateAttendanceSettings(admin, { geofencingEnabled: false, officeLat: null, officeLng: null });
    }));

    await t.test("people at a location with its own office are checked against that one", () => inOrg(async () => {
        const { createLocation, updateLocation } = await import("@/services/locations");
        const place = { name: "Lyon", country: "FR", currency: "EUR", timezone: "Europe/Paris", workDays: [1, 2, 3, 4, 5] };
        await assert.rejects(createLocation(admin, { ...place, officeLat: 45.76 }), status(400));
        const lyon = await createLocation(admin, { ...place, officeLat: 45.76, officeLng: 4.84, allowedRadius: 200 });
        await prisma.employeeProfile.update({ where: { userId: bob.id }, data: { locationId: lyon.id } });
        await Q.updateAttendanceSettings(admin, { geofencingEnabled: true });
        await assert.rejects(A.clockIn(bob, { latitude: 51.5, longitude: -0.12, accuracy: 10 }), status(422));
        const log = await A.clockIn(bob, { latitude: 45.76, longitude: 4.84, accuracy: 10 });
        await A.clockOut(bob, log.id, {});
        await assert.rejects(A.clockIn(ann, { latitude: 45.76, longitude: 4.84, accuracy: 10 }), status(409), "no main office to check against");
        await updateLocation(admin, lyon.id, place);
        await assert.rejects(A.clockIn(bob, { latitude: 45.76, longitude: 4.84, accuracy: 10 }), status(409));
        await Q.updateAttendanceSettings(admin, { geofencingEnabled: false });
        await prisma.employeeProfile.update({ where: { userId: bob.id }, data: { locationId: null } });
    }));

    await t.test("a correction uses the person's clock and is applied once", () => inOrg(async () => {
        await updateEmployee(admin, ann.id, { timezone: zone });
        const day = localNow(zone, new Date(Date.now() - 2 * 86400000)).day;
        const later = localNow(zone, new Date(Date.now() + 2 * 86400000)).day;
        const ask = { type: "FULL_DAY" as const, date: day, time: "09:00", reason: "Forgot my laptop" };
        await assert.rejects(A.createRegularization(ann, { ...ask, date: later }), status(400));
        await assert.rejects(A.createRegularization(ann, { ...ask, time: "25:00" }), status(400));
        const req = await A.createRegularization(ann, ask);
        await assert.rejects(A.createRegularization(ann, ask), status(409));
        await assert.rejects(A.decideRegularization(bob, req.id, "APPROVED"), status(403));
        await assert.rejects(A.decideRegularization(ann, req.id, "APPROVED"), status(403));
        const both = await Promise.allSettled([A.decideRegularization(lead, req.id, "APPROVED"), A.decideRegularization(admin, req.id, "APPROVED")]);
        assert.equal(both.filter(x => x.status === "fulfilled").length, 1);
        const logs = await prisma.attendanceLog.findMany({ where: { userId: ann.id } });
        assert.equal(logs.length, 1);
        assert.equal(logs[0].loginTime.toISOString(), A.zonedInstant(day, 540, zone).toISOString());
        await assert.rejects(A.createRegularization(ann, ask), status(409), "the day already has hours");

        const week = await Q.attendanceWeek(lead, ann.id, day);
        assert.equal(week.timezone, zone);
        assert.equal(week.days.find(d => d.day === day)!.workedMinutes, 480);
        await assert.rejects(Q.attendanceWeek(bob, ann.id, day), status(403));
    }));

    await t.test("a clock-out correction doesn't stretch a finished day", () => inOrg(async () => {
        const [log] = await prisma.attendanceLog.findMany({ where: { userId: ann.id } });
        const next = localNow(zone, new Date(Date.now() - 86400000)).day;
        const req = await A.createRegularization(ann, { type: "CLOCK_OUT", date: next, time: "00:30", reason: "Wrong time" });
        await A.decideRegularization(lead, req.id, "APPROVED");
        assert.equal((await prisma.attendanceLog.findUniqueOrThrow({ where: { id: log.id } })).logoutTime!.getTime(), log.logoutTime!.getTime());
        const added = await prisma.attendanceLog.findFirstOrThrow({ where: { userId: ann.id, id: { not: log.id } } });
        assert.equal(added.loginTime.getTime(), log.logoutTime!.getTime(), "no time is counted twice");
    }));
    await root.$disconnect();
});
