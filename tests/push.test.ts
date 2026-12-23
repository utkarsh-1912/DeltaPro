import { dbTest, makeOrg, status } from "./helpers";
import test from "node:test";
import assert from "node:assert/strict";
import { generateVAPIDKeys } from "web-push";

test("push devices", dbTest, async t => {
    const { rootPrisma } = await import("@/lib/prisma");
    const { addDevice, pushKey, removeDevice } = await import("@/services/push");
    const { users, inOrg } = await makeOrg("push", { ana: {}, bob: {} });
    const { ana, bob } = users;
    const keys = { p256dh: "p".repeat(87), auth: "a".repeat(22) };
    const at = (n: number | string) => ({ endpoint: `https://push.example.com/${ana.id}/${n}`, keys });
    const owners = async (n: number | string) => (await rootPrisma.pushDevice.findMany({ where: { endpoint: at(n).endpoint } })).map(d => d.userId);
    const clear = () => { for (const k of ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"]) delete process.env[k]; };
    t.after(clear);

    await t.test("off until the server has keys", async () => {
        clear();
        assert.equal(pushKey(), null);
        await assert.rejects(inOrg(() => addDevice(ana, at(1))), status(503));
    });
    const pair = generateVAPIDKeys();
    Object.assign(process.env, { VAPID_PUBLIC_KEY: pair.publicKey, VAPID_PRIVATE_KEY: pair.privateKey, VAPID_SUBJECT: "https://example.com" });

    await t.test("an address inside the network is refused", async () => {
        for (const endpoint of ["https://127.0.0.1/x", "https://localhost/x", "https://169.254.169.254/x"]) await assert.rejects(inOrg(() => addDevice(ana, { endpoint, keys })), status(400));
    });

    await t.test("a shared browser belongs to whoever signed in last", async () => {
        await inOrg(() => addDevice(ana, at("shared")));
        await inOrg(() => addDevice(bob, at("shared")));
        assert.deepEqual(await owners("shared"), [bob.id]);
        await inOrg(() => removeDevice(ana, at("shared").endpoint));
        assert.deepEqual(await owners("shared"), [bob.id], "nobody can remove someone else's");
        await inOrg(() => removeDevice(bob, at("shared").endpoint));
        assert.deepEqual(await owners("shared"), []);
    });

    await t.test("only the newest ten are kept", async () => {
        for (let i = 0; i < 11; i++) await inOrg(() => addDevice(ana, at(i)));
        assert.equal(await rootPrisma.pushDevice.count({ where: { userId: ana.id } }), 10);
        assert.deepEqual(await owners(0), []);
    });
});
