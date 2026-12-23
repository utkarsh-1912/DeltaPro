import { generateRequestDetails } from "web-push";
import { prisma, rootPrisma } from "@/lib/prisma";
import { HttpError } from "@/lib/errors";
import { log } from "@/lib/log";
import type { SessionUser } from "@/lib/api";
import { BlockedUrlError, checkUrl, safeFetch } from "@/integrations/safe-fetch";

/** Notifications on phones and desktops, through the browser's own push service. Off until the VAPID_* keys are set. */
const MAX_DEVICES = 10;

function vapid() {
    const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = process.env;
    return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

/** What a browser needs to subscribe, or null when push is off on this server. */
export const pushKey = () => vapid()?.publicKey ?? null;

export type DeviceInput = { endpoint: string; keys: { p256dh: string; auth: string } };

/** Remembers this browser. One that someone else used before now belongs to whoever is signed in. */
export async function addDevice(actor: SessionUser, { endpoint, keys }: DeviceInput) {
    if (!vapid()) throw new HttpError(503, "Push notifications aren't set up on this server.");
    try { checkUrl(endpoint); } catch (e) { throw new HttpError(400, e instanceof BlockedUrlError ? e.message : "This browser's push address isn't valid."); }
    await rootPrisma.pushDevice.deleteMany({ where: { endpoint } });
    await prisma.pushDevice.create({ data: { userId: actor.id, endpoint, ...keys } });
    const extra = await prisma.pushDevice.findMany({ where: { userId: actor.id }, orderBy: { createdAt: "desc" }, skip: MAX_DEVICES, select: { id: true } });
    if (extra.length) await prisma.pushDevice.deleteMany({ where: { id: { in: extra.map(d => d.id) } } });
}

export async function removeDevice(actor: SessionUser, endpoint: string) {
    await prisma.pushDevice.deleteMany({ where: { userId: actor.id, endpoint } });
}

/** Sends saved notifications to their owners' devices. One whose change was rolled back no longer exists, so it isn't sent. */
export async function pushNotifications(ids: string[]) {
    const details = vapid();
    if (!details || !ids.length) return;
    const notes = await rootPrisma.notification.findMany({
        where: { id: { in: ids }, user: { isActive: true } },
        select: { id: true, title: true, description: true, user: { select: { pushDevices: true } } },
    });
    await Promise.all(notes.flatMap(n => n.user.pushDevices.map(async d => {
        try {
            const r = generateRequestDetails({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify({ id: n.id, title: n.title, body: n.description }), { vapidDetails: details, TTL: 24 * 3600 });
            const { "Content-Length": _, ...headers } = r.headers as Record<string, string>; // fetch sets its own
            const res = await safeFetch(r.endpoint, { method: r.method, headers, body: r.body as BodyInit, signal: AbortSignal.timeout(10_000) });
            // The browser unsubscribed or was reset.
            if (res.status === 404 || res.status === 410) await rootPrisma.pushDevice.deleteMany({ where: { id: d.id } });
            else if (!res.ok) log.error("push.failed", new Error(`HTTP ${res.status}`), { deviceId: d.id });
        } catch (e) {
            log.error("push.failed", e, { deviceId: d.id });
        }
    })));
}
