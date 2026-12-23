import { randomUUID } from "node:crypto";
import { AwsClient } from "aws4fetch";
import { prisma, rootPrisma } from "@/lib/prisma";
import type { Db } from "@/lib/activity";
import { HttpError } from "@/lib/errors";
import { log } from "@/lib/log";
import { requireOrgId } from "@/server/context";

/**
 * Uploaded files in a private S3-compatible bucket (Cloudflare R2, Amazon S3, Backblaze B2 and others).
 * Without the STORAGE_* settings files stay in the database, so a small install needs nothing extra.
 */
const LINK_SECONDS = 60;
/** Longer than any upload takes, so the clean-up never removes a file that is still being saved. */
const GRACE_MS = 60 * 60 * 1000;

function bucket() {
    const { STORAGE_ENDPOINT: endpoint, STORAGE_BUCKET: name, STORAGE_ACCESS_KEY_ID: accessKeyId, STORAGE_SECRET_ACCESS_KEY: secretAccessKey, STORAGE_REGION: region = "auto" } = process.env;
    if (!endpoint || !name || !accessKeyId || !secretAccessKey) return null;
    const base = `${endpoint.replace(/\/+$/, "")}/${encodeURIComponent(name)}`;
    return { client: new AwsClient({ accessKeyId, secretAccessKey, region, service: "s3", retries: 2 }), url: (key: string) => `${base}/${key}` };
}

export const storageOn = () => !!bucket();

function required() {
    const b = bucket();
    if (!b) throw new HttpError(503, "File storage isn't set up on this server, so this file can't be opened. Ask whoever runs DeltaPro.");
    return b;
}

async function put(key: string, content: Uint8Array<ArrayBuffer>, mimeType: string) {
    const { client, url } = required();
    const res = await client.fetch(url(key), { method: "PUT", body: content, headers: { "Content-Type": mimeType }, signal: AbortSignal.timeout(30_000) }).catch(e => { log.error("storage.put_failed", e); return null; });
    if (!res?.ok) {
        if (res) log.error("storage.put_failed", new Error(`HTTP ${res.status}`));
        throw new HttpError(502, "The file couldn't be saved. Try again in a minute.");
    }
}

/**
 * Stores a file, then runs `save` with where it went. The key is listed for removal first and taken off
 * the list together with the row that uses it, so a crash in between can't leave a file nobody owns.
 */
export async function storeFile<T>(content: Uint8Array<ArrayBuffer>, mimeType: string, save: (db: Db, at: { storageKey: string } | { content: Uint8Array<ArrayBuffer> }) => Promise<T>): Promise<T> {
    if (!storageOn()) return save(prisma, { content });
    const storageKey = `${requireOrgId()}/${randomUUID()}`;
    await prisma.fileRemoval.create({ data: { storageKey } });
    await put(storageKey, content, mimeType);
    return prisma.$transaction(async tx => {
        await tx.fileRemoval.delete({ where: { storageKey } });
        return save(tx, { storageKey });
    });
}

/** A link that opens one file for a minute. Whoever holds it can use it, so check permission first. */
export async function fileLink(key: string, opts: { mimeType: string; disposition: string }) {
    const { client, url } = required();
    const link = new URL(url(key));
    link.searchParams.set("X-Amz-Expires", String(LINK_SECONDS));
    link.searchParams.set("response-content-type", opts.mimeType);
    link.searchParams.set("response-content-disposition", opts.disposition);
    return (await client.sign(link.toString(), { aws: { signQuery: true } })).url;
}

/** Lists files for removal, in the same transaction as the change that orphans them. */
export async function forgetFiles(db: Db, keys: (string | null)[]) {
    const data = keys.flatMap(storageKey => (storageKey ? [{ storageKey, createdAt: new Date(0) }] : []));
    if (data.length) await db.fileRemoval.createMany({ data, skipDuplicates: true });
}

/** Deletes listed files from the bucket. One that fails stays listed for the next run. */
export async function removeForgottenFiles() {
    const b = bucket();
    if (!b) return 0;
    const due = await rootPrisma.fileRemoval.findMany({ where: { createdAt: { lt: new Date(Date.now() - GRACE_MS) } }, orderBy: { createdAt: "asc" }, take: 500 });
    let removed = 0;
    for (const { storageKey } of due) {
        const res = await b.client.fetch(b.url(storageKey), { method: "DELETE", signal: AbortSignal.timeout(10_000) }).catch(() => null);
        if (!res?.ok && res?.status !== 404) { log.error("storage.delete_failed", new Error(`HTTP ${res?.status ?? "no answer"}`)); continue; }
        await rootPrisma.fileRemoval.deleteMany({ where: { storageKey } });
        removed++;
    }
    return removed;
}

/** Moves files saved in the database to the bucket. Safe to stop and run again. */
export async function moveFilesToStorage() {
    required();
    let moved = 0;
    for (;;) {
        const doc = await rootPrisma.document.findFirst({ where: { storageKey: null, content: { not: null } }, select: { id: true, organizationId: true, content: true, mimeType: true } });
        if (!doc?.content) return moved;
        const storageKey = `${doc.organizationId}/${randomUUID()}`;
        await rootPrisma.fileRemoval.create({ data: { storageKey } });
        await put(storageKey, doc.content, doc.mimeType);
        // If the document was deleted meanwhile, the copy stays listed and is cleaned up.
        await rootPrisma.$transaction(async tx => {
            const { count } = await tx.document.updateMany({ where: { id: doc.id, storageKey: null }, data: { storageKey, content: null } });
            if (count) { await tx.fileRemoval.delete({ where: { storageKey } }); moved++; }
        });
    }
}
