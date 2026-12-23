import { dbTest, makeOrg, status } from "./helpers";
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

test("uploaded files in a bucket", dbTest, async t => {
    // A stand-in bucket: keeps what is PUT and can be told to refuse.
    const files = new Map<string, { type: string; body: string }>();
    const refuse = { PUT: false, DELETE: false };
    const bucket = createServer((req, res) => {
        const key = decodeURIComponent(new URL(req.url!, "http://x").pathname.replace("/files/", ""));
        const chunks: Buffer[] = [];
        req.on("data", c => chunks.push(c)).on("end", () => {
            const signed = !!req.headers.authorization?.includes("AWS4-HMAC-SHA256") || req.url!.includes("X-Amz-Signature=");
            if (!signed || refuse[req.method as "PUT" | "DELETE"]) return res.writeHead(403).end();
            if (req.method === "PUT") files.set(key, { type: String(req.headers["content-type"]), body: Buffer.concat(chunks).toString() });
            if (req.method === "DELETE") files.delete(key);
            const found = files.get(key);
            if (req.method === "GET") return found ? res.writeHead(200).end(found.body) : res.writeHead(404).end();
            res.writeHead(200).end();
        });
    });
    await new Promise<void>(r => bucket.listen(0, "127.0.0.1", r));
    const on = { STORAGE_ENDPOINT: `http://127.0.0.1:${(bucket.address() as AddressInfo).port}`, STORAGE_BUCKET: "files", STORAGE_ACCESS_KEY_ID: "key", STORAGE_SECRET_ACCESS_KEY: "secret" };
    const off = () => Object.keys(on).forEach(k => delete process.env[k]);
    t.after(() => { off(); bucket.close(); });

    const { rootPrisma } = await import("@/lib/prisma");
    const { deleteDocument, openDocument, uploadDocument } = await import("@/services/documents");
    const { erasePersonalData } = await import("@/services/privacy");
    const { moveFilesToStorage, removeForgottenFiles } = await import("@/services/storage");
    const { org, users, inOrg } = await makeOrg("files", { sam: {}, kim: {} });
    const as = (u: any) => ({ ...u, organizationId: org.id });
    const file = (body: string) => new File([body], "a b.txt", { type: "text/plain" });
    const upload = (u: any, body: string, more = {}) => inOrg(() => uploadDocument(as(u), { file: file(body), category: "OTHER", ...more }));
    const row = (id: string) => rootPrisma.document.findUniqueOrThrow({ where: { id } });

    off();
    const old = await upload(users.sam, "kept in the database");
    Object.assign(process.env, on);
    const doc = await upload(users.sam, "kept in the bucket");

    await t.test("the file goes to the bucket under its organization, not the database", async () => {
        const { storageKey, content } = await row(doc.id);
        assert.ok(storageKey!.startsWith(`${org.id}/`));
        assert.equal(content, null);
        assert.deepEqual(files.get(storageKey!), { type: "text/plain", body: "kept in the bucket" });
        assert.equal(await rootPrisma.fileRemoval.count({ where: { storageKey: storageKey! } }), 0);
    });

    await t.test("only people allowed to read it get a link, and the link is short-lived", async () => {
        const { link } = await inOrg(() => openDocument(as(users.sam), doc.id, true)) as { link: string };
        assert.equal(new URL(link).searchParams.get("X-Amz-Expires"), "60");
        assert.match(new URL(link).searchParams.get("response-content-disposition")!, /^attachment.*a%20b\.txt/);
        assert.equal(await (await fetch(link)).text(), "kept in the bucket");
        await assert.rejects(inOrg(() => openDocument(as(users.kim), doc.id, true)), status(403));
        assert.ok("content" in await inOrg(() => openDocument(as(users.sam), old.id, false)));
    });

    await t.test("a refused upload saves nothing", async () => {
        refuse.PUT = true;
        await assert.rejects(upload(users.kim, "lost"), status(502));
        refuse.PUT = false;
        assert.equal(await rootPrisma.document.count({ where: { userId: users.kim.id } }), 0);
    });

    await t.test("files already in the database move once", async () => {
        await moveFilesToStorage();
        const { storageKey, content } = await row(old.id);
        assert.equal(content, null);
        assert.equal(files.get(storageKey!)!.body, "kept in the database");
    });

    await t.test("a deleted document's file is removed, and tried again if the bucket refuses", async () => {
        const { storageKey } = await row(doc.id);
        await inOrg(() => deleteDocument(as(users.sam), doc.id));
        refuse.DELETE = true;
        await removeForgottenFiles();
        assert.ok(files.has(storageKey!));
        refuse.DELETE = false;
        await removeForgottenFiles();
        assert.ok(!files.has(storageKey!));
    });

    await t.test("erasing a person removes their files", async () => {
        const { storageKey } = await row(old.id);
        await rootPrisma.user.update({ where: { id: users.sam.id }, data: { isActive: false } });
        await inOrg(() => erasePersonalData(as(users.admin), users.sam.id, users.sam.email));
        await removeForgottenFiles();
        assert.ok(!files.has(storageKey!));
    });
});
