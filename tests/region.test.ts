import test from "node:test";
import assert from "node:assert/strict";
import { dbTest, makeOrg, run, status } from "./helpers";

const utc = (day: string) => new Date(`${day}T00:00:00Z`);

test("days off follow the person's own week and holidays", async () => {
    const { daysOff } = await import("@/services/region");
    // Friday 1 to Thursday 7 January 2027.
    const off = (workDays: number[], holidays: string[] = []) => [...daysOff(workDays, new Set(holidays), utc("2027-01-01"), utc("2027-01-07"))];
    assert.deepEqual(off([1, 2, 3, 4, 5]), ["2027-01-02", "2027-01-03"]);
    assert.deepEqual(off([0, 1, 2, 3, 4]), ["2027-01-01", "2027-01-02"]);
    assert.deepEqual(off([1, 2, 3, 4, 5], ["2027-01-01", "2027-01-02"]), ["2027-01-01", "2027-01-02", "2027-01-03"], "a holiday at a weekend isn't counted twice");
});

test("calendar days and region settings are checked", async () => {
    const { assertRegion, parseDay } = await import("@/services/shared");
    assert.equal(parseDay("2028-02-29").toISOString(), "2028-02-29T00:00:00.000Z");
    for (const bad of ["2027-02-29", "2027-13-01", "31/01/2027", "2027-01-31T10:00:00Z", ""]) assert.throws(() => parseDay(bad), status(400), bad);
    assertRegion({ country: "KE", currency: "KES", timezone: "Africa/Nairobi", locale: "en-KE", workDays: [0, 6], weekStart: 0, weeklyHours: 37.5 });
    for (const bad of [{ country: "XX" }, { currency: "ABC" }, { timezone: "Mars/Base" }, { workDays: [] }, { workDays: [1, 1] }, { workDays: [7] }, { weekStart: 9 }, { weeklyHours: 0 }]) assert.throws(() => assertRegion(bad), status(400), JSON.stringify(bad));
});

test("locations, holidays and region", dbTest, async t => {
    const { prisma, rootPrisma: root } = await import("@/lib/prisma");
    const R = await import("@/services/region");
    const L = await import("@/services/locations");
    const H = await import("@/services/holidays");
    const { createOrganization, organizationOverview, updateOrganization } = await import("@/services/organizations");
    const { org, users, inOrg } = await makeOrg("region", { hr: { role: "HR" }, lead: { role: "PM" }, dubai: {}, home: {} });
    const { admin, hr, lead, dubai, home } = users;
    const office = { name: "Dubai", country: "AE", currency: "AED", timezone: "Asia/Dubai", workDays: [0, 1, 2, 3, 4] };
    let locationId = "";

    await t.test("a new organization takes its country's settings and gets starter leave", async () => {
        const o = await createOrganization(`Nairobi ${run}`, { region: { country: "KE", timezone: "UTC" } });
        assert.deepEqual([o.country, o.currency, o.timezone, o.locale], ["KE", "KES", "UTC", "en-KE"]);
        const policies = await root.leavePolicy.findMany({ where: { organizationId: o.id }, orderBy: { code: "asc" } });
        assert.deepEqual(policies.map(p => [p.code, p.days, p.paid]), [["SICK", 10, true], ["UNPAID", 0, false], ["VACATION", 20, true]]);
    });

    await t.test("only HR and admins manage locations, with real values and one name each", () => inOrg(async () => {
        await assert.rejects(L.createLocation(lead, office), status(403));
        await assert.rejects(L.createLocation(hr, { ...office, country: "ZZ" }), status(400));
        await assert.rejects(L.createLocation(hr, { ...office, workDays: [] }), status(400));
        locationId = (await L.createLocation(hr, office)).id;
        await assert.rejects(L.createLocation(hr, office), status(409));
    }));

    await t.test("a person's location and own time zone win over the organization", () => inOrg(async () => {
        await prisma.employeeProfile.update({ where: { userId: dubai.id }, data: { locationId } });
        const r = await R.regionForUser(dubai.id);
        assert.deepEqual([r.country, r.currency, r.timezone, r.workDays, r.locationId], ["AE", "AED", "Asia/Dubai", [0, 1, 2, 3, 4], locationId]);
        await prisma.employeeProfile.update({ where: { userId: dubai.id }, data: { timezone: "Europe/Lisbon" } });
        assert.equal((await R.regionForUser(dubai.id)).timezone, "Europe/Lisbon");
        assert.deepEqual([(await R.regionForUser(home.id)).country, (await R.regionForUser(home.id)).locationId], [org.country, null]);
    }));

    await t.test("holidays count only for the people they cover", () => inOrg(async () => {
        await assert.rejects(H.addHolidays(lead, [{ date: "2027-01-04", name: "No" }]), status(403));
        await assert.rejects(H.addHolidays(hr, [{ date: "2027-02-30", name: "No" }]), status(400));
        await H.addHolidays(hr, [{ date: "2027-01-04", name: "UAE day", country: "AE" }, { date: "2027-01-05", name: "Company day" }, { date: "2027-01-06", name: "Optional day", optional: true }]);
        // Sunday 3 to Saturday 9 January 2027.
        assert.equal(await R.workingDaysFor(dubai.id, utc("2027-01-03"), utc("2027-01-09")), 3);
        assert.equal(await R.workingDaysFor(home.id, utc("2027-01-03"), utc("2027-01-09")), 4);
        const off = await R.offDaysFor([dubai.id, home.id], utc("2027-01-04"), utc("2027-01-04"));
        assert.deepEqual([off.get(dubai.id)!.size, off.get(home.id)!.size], [1, 0]);
        assert.equal((await H.listHolidays(2027)).length, 3);
        assert.equal((await H.listHolidays(2027, "BR")).length, 2);
        await H.addHolidays(hr, [{ date: "2027-01-05", name: "Renamed" }]);
        assert.deepEqual((await H.listHolidays(2027)).map(h => h.name), ["UAE day", "Renamed", "Optional day"]);
        const id = (await H.listHolidays(2027))[0].id;
        await H.deleteHoliday(hr, id);
        await assert.rejects(H.deleteHoliday(hr, id), status(404));
    }));

    await t.test("a location with people can't be deleted, nor can another organization's", async () => {
        await assert.rejects(inOrg(() => L.deleteLocation(hr, locationId)), (e: any) => e.status === 409 && /1 person/.test(e.message));
        const other = await makeOrg("region-other");
        await assert.rejects(other.inOrg(() => L.updateLocation(other.users.admin, locationId, office)), status(404));
        await assert.rejects(other.inOrg(() => L.deleteLocation(other.users.admin, locationId)), status(404));
        await inOrg(() => prisma.employeeProfile.update({ where: { userId: dubai.id }, data: { locationId: null } }));
        await inOrg(() => L.deleteLocation(hr, locationId));
        await assert.rejects(inOrg(() => L.deleteLocation(hr, locationId)), status(404));
    });

    await t.test("organization settings are checked and change what people get", () => inOrg(async () => {
        await assert.rejects(updateOrganization(hr, org.id, { country: "JP" }), status(403));
        await assert.rejects(updateOrganization(admin, org.id, { timezone: "Nowhere" }), status(400));
        const updated = await updateOrganization(admin, org.id, { country: "JP", currency: "JPY", timezone: "Asia/Tokyo", workDays: [1, 2, 3, 4], attendanceLop: true });
        assert.equal((await R.orgRegion()).currency, "JPY");
        assert.equal((await R.regionForUser(home.id)).timezone, "Asia/Tokyo");
        const { organization } = await organizationOverview(updated);
        assert.equal(organization.attendanceLop, true);
        assert.ok(!("payrollSettings" in organization));
    }));

    await root.$disconnect();
});
