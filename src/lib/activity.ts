import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma, type Db } from "@/lib/prisma";
import { log } from "@/lib/log";
import { currentTenant, type TenantContext } from "@/server/context";

export type { Db };

export type NotificationType = "success" | "alert" | "task" | "info";

/** Notifications made while handling one request, sent to devices together once its changes are saved. */
const waiting = new WeakMap<TenantContext, string[]>();

function pushLater(id: string) {
    const ctx = currentTenant();
    if (!ctx || !process.env.VAPID_PRIVATE_KEY) return;
    const ids = waiting.get(ctx);
    if (ids) return void ids.push(id);
    const batch = [id];
    try {
        after(async () => {
            waiting.delete(ctx);
            const { pushNotifications } = await import("@/services/push");
            await pushNotifications(batch).catch(e => log.error("push.failed", e));
        });
        waiting.set(ctx, batch);
    } catch {
        // Outside a request (scripts, tests) they are only shown in the app.
    }
}

export async function notify(
    db: Db,
    userId: string | null | undefined,
    title: string,
    description: string,
    type: NotificationType = "info",
) {
    if (!userId) return;
    pushLater((await db.notification.create({ data: { userId, title, description, type }, select: { id: true } })).id);
}

export async function audit(
    db: Db,
    actorId: string | null | undefined,
    action: string,
    entityType: string,
    entityId: string,
    data?: Prisma.InputJsonValue,
) {
    await db.auditLog.create({ data: { actorId: actorId ?? null, action, entityType, entityId, data } });
}

export { prisma };
