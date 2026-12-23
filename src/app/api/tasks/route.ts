import { z } from "zod";
import { TaskPriority, TaskStatus, TaskType } from "@prisma/client";
import { parseBody, route } from "@/lib/api";
import { pageInput } from "@/lib/paging";
import { createTask } from "@/services/tasks";
import { listTasks } from "@/services/workspace";

export const dynamic = "force-dynamic";

const statuses = z.union([z.literal("open"), z.nativeEnum(TaskStatus)]).nullable();

/** ?projectId &assigneeId (or "nobody") &priority, each with commas for several, &q &status (or "open") &cursor &limit */
export const GET = route(async ({ req }) => {
    const p = new URL(req.url).searchParams;
    const several = (name: string) => (p.get(name) ?? "").split(",").filter(Boolean);
    const priorities = z.array(z.nativeEnum(TaskPriority)).parse(several("priority"));
    return listTasks({ projectIds: several("projectId"), assigneeIds: several("assigneeId"), priorities, q: p.get("q"), status: statuses.parse(p.get("status")) }, pageInput(req.url));
});

const schema = z.object({
    title: z.string().trim().min(1).max(300),
    description: z.string().max(20000).nullable().optional(),
    projectId: z.string(),
    status: z.nativeEnum(TaskStatus).optional(),
    priority: z.nativeEnum(TaskPriority).optional(),
    type: z.nativeEnum(TaskType).optional(),
    assigneeId: z.string().nullable().optional(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2027-01-31.").nullable().optional(),
});

export const POST = route(async ({ req, user }) => Response.json(await createTask(user, await parseBody(req, schema)), { status: 201 }));
