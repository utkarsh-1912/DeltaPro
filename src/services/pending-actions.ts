import { z } from "zod";
import { TaskPriority, TaskStatus, type PendingAction } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/activity";
import { HttpError, isManager, type SessionUser } from "@/lib/api";
import { log } from "@/lib/log";
import { formatDayRange, formatNumber } from "@/lib/region";
import { appBaseUrl } from "@/integrations/http";
import { accessFor } from "./oauth/access";
import type { ScopeName } from "./oauth/scopes";
import { createLeaveRequest, decideLeave, listApprovals, myLeaveTypes, previewLeave } from "./leave";
import { orgRegion } from "./region";
import { ymd } from "./shared";
import { addTaskComment, createTask, updateTask } from "./tasks";

// Changes an outside assistant asked for. The assistant only gets a link. The change happens when the
// person opens it and confirms, once, within ten minutes, if they still may and nothing has moved.

const MINUTES = 10;
const MAX_WAITING = 20;

export type Summary = { title: string; confirmLabel: string; items: { label: string; value: string }[]; note?: string };

type Kind<I extends z.ZodTypeAny, S extends z.ZodTypeAny> = {
    scope: ScopeName;
    input: I;
    /** What the change depended on when the person was asked. Compared again before it is carried out. */
    seen: S;
    prepare(actor: SessionUser, input: z.infer<I>): Promise<{ seen: z.infer<S>; summary: Summary }>;
    run(actor: SessionUser, input: z.infer<I>, seen: z.infer<S>): Promise<string>;
};
const kind = <I extends z.ZodTypeAny, S extends z.ZodTypeAny>(k: Kind<I, S>) => k;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2027-03-15.").refine(d => {
    const t = new Date(`${d}T00:00:00Z`);
    return !Number.isNaN(t.getTime()) && ymd(t) === d;
}, "That date doesn't exist.");
const text = (max: number) => z.string().trim().min(1).max(max);
const taskKey = z.string().trim().max(30);

const words = (code: string) => code.charAt(0).toUpperCase() + code.slice(1).toLowerCase().replace(/_/g, " ");
const changed = () => new HttpError(409, "This changed after the assistant asked, so nothing was done. Ask the assistant again.");

async function leaveDays(actor: SessionUser, i: { startDate: string; endDate: string; isHalfDay?: boolean }) {
    if (i.isHalfDay && i.startDate !== i.endDate) throw new HttpError(400, "A half day must start and end on the same date.");
    const { days } = await previewLeave(actor, i);
    if (!days) throw new HttpError(400, "You don't work on these dates. They are days off or holidays.");
    return i.isHalfDay ? 0.5 : days;
}

async function leaveType(actor: SessionUser, code: string) {
    const types = await myLeaveTypes(actor);
    const type = types.find(t => t.code === code);
    if (!type) throw new HttpError(400, `Use one of these types: ${types.map(t => t.code).join(", ") || "none are set up"}.`);
    return type;
}

async function leaveToDecide(actor: SessionUser, id: string) {
    const [r] = (await listApprovals(actor, { id })).items;
    if (!r) throw new HttpError(404, "That request isn't waiting for your decision.");
    return r;
}
const leaveSeen = (r: { startDate: string; endDate: string; duration: number; type: string }) => ({ startDate: r.startDate, endDate: r.endDate, duration: r.duration, type: r.type });

/** Your own tasks, or any for managers. Narrower than the app, where the whole team can move cards. */
async function taskFor(actor: SessionUser, key: string) {
    const task = await prisma.task.findFirst({ where: { key }, include: { project: { select: { name: true } } } });
    if (!task || (task.assigneeId !== actor.id && task.reporterId !== actor.id && !isManager(actor))) throw new HttpError(404, `There is no task ${key} that you work on.`);
    return task;
}

const KINDS = {
    "leave.request": kind({
        scope: "leave:request",
        input: z.object({ type: z.string().trim().toUpperCase().pipe(z.string().min(1).max(40)), startDate: day, endDate: day, isHalfDay: z.boolean().optional(), reason: text(500).optional() }).strict(),
        seen: z.object({ days: z.number() }),
        async prepare(actor, i) {
            const [days, type, region] = await Promise.all([leaveDays(actor, i), leaveType(actor, i.type), orgRegion()]);
            return {
                seen: { days },
                summary: {
                    title: "Request time off",
                    confirmLabel: "Send request",
                    items: [
                        { label: "Type", value: type.paid ? type.name : `${type.name} (unpaid)` },
                        { label: "Dates", value: formatDayRange(i.startDate, i.endDate, region) },
                        { label: "Working days", value: formatNumber(days, region) },
                        { label: "Reason", value: i.reason ?? "None given" },
                    ],
                    note: "It goes to your manager for approval.",
                },
            };
        },
        async run(actor, i, seen) {
            if ((await leaveDays(actor, i)) !== seen.days) throw changed();
            await createLeaveRequest(actor, i);
            return "Your request was sent for approval.";
        },
    }),
    "leave.decide": kind({
        scope: "leave:approve",
        input: z.object({ requestId: text(60), decision: z.enum(["APPROVED", "REJECTED"]) }).strict(),
        seen: z.object({ startDate: z.string(), endDate: z.string(), duration: z.number(), type: z.string() }),
        async prepare(actor, i) {
            const r = await leaveToDecide(actor, i.requestId), region = await orgRegion();
            const approve = i.decision === "APPROVED";
            return {
                seen: leaveSeen(r),
                summary: {
                    title: approve ? "Approve time off" : "Decline time off",
                    confirmLabel: approve ? "Approve" : "Decline",
                    items: [
                        { label: "Person", value: r.user.name ?? "Unknown" },
                        { label: "Type", value: r.typeName },
                        { label: "Dates", value: formatDayRange(r.startDate, r.endDate, region) },
                        { label: "Working days", value: formatNumber(r.duration, region) },
                        { label: "Their reason", value: r.reason || "None given" },
                    ],
                    note: "They will be told about your decision.",
                },
            };
        },
        async run(actor, i, seen) {
            // Rebuilt in a fixed order, because JSON columns don't keep one.
            const now = leaveSeen(await leaveToDecide(actor, i.requestId));
            if (JSON.stringify(now) !== JSON.stringify(leaveSeen(seen))) throw changed();
            await decideLeave(actor, i.requestId, i.decision);
            return i.decision === "APPROVED" ? "The request was approved." : "The request was declined.";
        },
    }),
    "task.create": kind({
        scope: "tasks:write",
        input: z.object({ project: taskKey, title: text(200), description: text(4000).optional(), priority: z.nativeEnum(TaskPriority).default("MEDIUM"), assignToMe: z.boolean().default(true) }).strict(),
        seen: z.object({ projectId: z.string() }),
        async prepare(actor, i) {
            const project = await prisma.project.findFirst({ where: { key: i.project }, select: { id: true, name: true } });
            if (!project) throw new HttpError(404, `There is no project ${i.project}.`);
            return {
                seen: { projectId: project.id },
                summary: {
                    title: "Create a task",
                    confirmLabel: "Create task",
                    items: [
                        { label: "Project", value: project.name },
                        { label: "Title", value: i.title },
                        { label: "Description", value: i.description ?? "None" },
                        { label: "Priority", value: words(i.priority) },
                        { label: "Assigned to", value: i.assignToMe ? actor.name ?? "You" : "Nobody" },
                    ],
                },
            };
        },
        async run(actor, i, seen) {
            const project = await prisma.project.findFirst({ where: { id: seen.projectId, key: i.project }, select: { id: true } });
            if (!project) throw changed();
            const task = await createTask(actor, { title: i.title, description: i.description, projectId: project.id, priority: i.priority, assigneeId: i.assignToMe ? actor.id : null });
            return `Task ${task.key} was created.`;
        },
    }),
    "task.status": kind({
        scope: "tasks:write",
        input: z.object({ task: taskKey, status: z.nativeEnum(TaskStatus) }).strict(),
        seen: z.object({ id: z.string(), updatedAt: z.string() }),
        async prepare(actor, i) {
            const t = await taskFor(actor, i.task);
            if (t.status === i.status) throw new HttpError(400, `${t.key} is already ${words(t.status).toLowerCase()}.`);
            return {
                seen: { id: t.id, updatedAt: t.updatedAt.toISOString() },
                summary: {
                    title: "Move a task",
                    confirmLabel: "Move task",
                    items: [{ label: "Task", value: `${t.key}: ${t.title}` }, { label: "Project", value: t.project.name }, { label: "From", value: words(t.status) }, { label: "To", value: words(i.status) }],
                },
            };
        },
        async run(actor, i, seen) {
            const t = await taskFor(actor, i.task);
            if (t.id !== seen.id || t.updatedAt.toISOString() !== seen.updatedAt) throw changed();
            await updateTask(actor, t.id, { status: i.status });
            return `${t.key} is now ${words(i.status).toLowerCase()}.`;
        },
    }),
    "task.comment": kind({
        scope: "tasks:write",
        input: z.object({ task: taskKey, comment: text(4000) }).strict(),
        seen: z.object({ id: z.string() }),
        async prepare(actor, i) {
            const t = await taskFor(actor, i.task);
            return {
                seen: { id: t.id },
                summary: { title: "Comment on a task", confirmLabel: "Post comment", items: [{ label: "Task", value: `${t.key}: ${t.title}` }, { label: "Comment", value: i.comment }], note: "It is posted in your name. Everyone on the project can read it." },
            };
        },
        async run(actor, i, seen) {
            const t = await taskFor(actor, i.task);
            if (t.id !== seen.id) throw changed();
            await addTaskComment(actor, t.id, i.comment);
            return `Your comment was posted on ${t.key}.`;
        },
    }),
};

export type PendingKind = keyof typeof KINDS;
const kindOf = (name: string) => (Object.hasOwn(KINDS, name) ? KINDS[name as PendingKind] as unknown as Kind<z.ZodTypeAny, z.ZodTypeAny> : null);

/** Records what an assistant asked for and returns the page where the person decides. */
export async function propose(actor: SessionUser, client: { id: string; name: string }, name: PendingKind, input: unknown) {
    const k = kindOf(name)!;
    const parsed = k.input.safeParse(input);
    if (!parsed.success) throw new HttpError(400, `${parsed.error.issues[0].path.join(".") || "Input"}: ${parsed.error.issues[0].message}`);
    if ((await prisma.pendingAction.count({ where: { userId: actor.id, usedAt: null, expiresAt: { gt: new Date() } } })) >= MAX_WAITING) {
        throw new HttpError(429, "Too many changes are waiting to be confirmed. Confirm or dismiss some first.");
    }
    const { seen, summary } = await k.prepare(actor, parsed.data);
    const action = await prisma.pendingAction.create({
        data: { userId: actor.id, clientId: client.id, clientName: client.name, kind: name, payload: { input: parsed.data, seen }, summary, expiresAt: new Date(Date.now() + MINUTES * 60_000) },
    });
    return { confirmUrl: `${appBaseUrl()}/confirm/${action.id}`, expiresAt: action.expiresAt.toISOString(), summary };
}

/** Only ever the person's own. Someone else's looks the same as one that never existed. */
async function mine(actor: SessionUser, id: string) {
    const action = await prisma.pendingAction.findFirst({ where: { id, userId: actor.id } });
    if (!action) throw new HttpError(404, "There is nothing to confirm here. It may belong to another account.");
    return action;
}

const stateOf = (a: PendingAction) => (a.usedAt ? "used" as const : a.expiresAt <= new Date() ? "expired" as const : "waiting" as const);
const view = (a: PendingAction) => ({ id: a.id, appName: a.clientName, appHost: new URL(a.clientId).hostname, summary: a.summary as unknown as Summary, state: stateOf(a), result: a.result, createdAt: a.createdAt, expiresAt: a.expiresAt });

export const getPending = async (actor: SessionUser, id: string) => view(await mine(actor, id));

export async function decidePending(actor: SessionUser, id: string, confirm: boolean) {
    const action = await mine(actor, id);
    // Claimed before it runs: two clicks or two tabs can't do it twice.
    const claimed = await prisma.pendingAction.updateMany({ where: { id, userId: actor.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date(), result: confirm ? null : "You dismissed this. Nothing was done." } });
    if (!claimed.count) throw new HttpError(409, stateOf(await mine(actor, id)) === "expired" ? "This expired. Ask the assistant again." : "This was already answered.");
    if (!confirm) return view(await mine(actor, id));

    let result: string, error: HttpError | null = null;
    try {
        const k = kindOf(action.kind);
        // Role, organization rule and plan as they are now, and the connection the request came through must still exist.
        const [access, connected] = await Promise.all([
            accessFor(actor.id, actor.organizationId, action.clientId),
            k ? prisma.oAuthGrant.count({ where: { userId: actor.id, clientId: action.clientId, revokedAt: null, scopes: { has: k.scope } } }) : 0,
        ]);
        if (!k || !connected || !access?.permitted.includes(k.scope)) throw new HttpError(403, "This app can no longer ask for this. Nothing was done.");
        const payload = action.payload as { input: unknown; seen: unknown };
        result = await k.run(access.actor, k.input.parse(payload.input), k.seen.parse(payload.seen));
        await audit(prisma, actor.id, "assistant.confirmed", "PendingAction", id, { kind: action.kind, clientId: action.clientId });
    } catch (e) {
        if (!(e instanceof HttpError)) log.error("pending_action.failed", e, { kind: action.kind });
        error = e instanceof HttpError ? e : new HttpError(500, "Something went wrong on our side. Check whether the change was made before asking again.");
        result = error.message;
    }
    await prisma.pendingAction.update({ where: { id }, data: { result } });
    if (error) throw error;
    return view(await mine(actor, id));
}
