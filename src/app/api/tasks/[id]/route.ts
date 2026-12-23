import { z } from "zod";
import { TaskPriority, TaskStatus, TaskType } from "@prisma/client";
import { parseBody, route } from "@/lib/api";
import { updateTask } from "@/services/tasks";
import { deleteTask, getTask } from "@/services/workspace";

export const dynamic = "force-dynamic";

/** The task with its comments. */
export const GET = route<{ id: string }>(async ({ user, params }) => getTask(user, params.id));

const schema = z.object({
    title: z.string().trim().min(1).max(300).optional(),
    description: z.string().max(20000).nullable().optional(),
    status: z.nativeEnum(TaskStatus).optional(),
    priority: z.nativeEnum(TaskPriority).optional(),
    type: z.nativeEnum(TaskType).optional(),
    assigneeId: z.string().nullable().optional(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2027-01-31.").nullable().optional(),
    base: z.object({ title: z.string().optional(), description: z.string().nullable().optional() }).optional(),
});

/** Send only the fields that changed. `base` holds the text the editor started from; a newer version answers 409. */
export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
    const { base, ...patch } = await parseBody(req, schema);
    return updateTask(user, params.id, patch, { base });
});

/** Reporter, project owner or a manager can delete a task. */
export const DELETE = route<{ id: string }>(async ({ user, params }) => deleteTask(user, params.id));
