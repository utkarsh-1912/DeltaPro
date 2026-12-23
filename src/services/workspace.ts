import { TaskStatus, type Prisma, type TaskPriority } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit, notify } from "@/lib/activity";
import { HttpError, assertTeamAccess, isManager, isPeopleAdmin, type SessionUser } from "@/lib/api";
import { containsText, sortedBy, type PageInput } from "@/lib/paging";
import { assertPeople } from "./shared";

const PERSON = { select: { id: true, name: true, email: true, image: true, role: true } } as const;

// ---------- Projects ----------

/** Progress is the share of a project's tasks that are done. Status follows from the same counts. */
export async function listProjects(actor: SessionUser) {
    const [projects, counts] = await Promise.all([
        prisma.project.findMany({
            include: {
                owner: { select: { id: true, name: true, email: true, image: true } },
                team: { select: { id: true, name: true, members: { select: { id: true, name: true }, orderBy: { name: "asc" } } } },
            },
            orderBy: { updatedAt: "desc" },
        }),
        prisma.task.groupBy({ by: ["projectId", "status"], _count: { _all: true } }),
    ]);
    const byProject = new Map<string, Record<TaskStatus, number>>();
    for (const c of counts) {
        const row = byProject.get(c.projectId) ?? { TODO: 0, IN_PROGRESS: 0, REVIEW: 0, DONE: 0 };
        row[c.status] = c._count._all;
        byProject.set(c.projectId, row);
    }
    return projects.map(project => {
        const tasks = byProject.get(project.id) ?? { TODO: 0, IN_PROGRESS: 0, REVIEW: 0, DONE: 0 };
        const total = tasks.TODO + tasks.IN_PROGRESS + tasks.REVIEW + tasks.DONE;
        // Rounded down, so 100% always means every task is done.
        const progress = total ? Math.floor((tasks.DONE / total) * 100) : 0;
        const status = total > 0 && tasks.DONE === total ? "COMPLETED" : total === tasks.TODO ? "NOT_STARTED" : "IN_PROGRESS";
        return { ...project, tasks, taskCount: total, progress, status, canEdit: isManager(actor) || project.ownerId === actor.id };
    });
}

/** Teams this person may attach to a project. */
export const projectTeams = (actor: SessionUser) =>
    isManager(actor)
        ? prisma.team.findMany({ where: isPeopleAdmin(actor) ? {} : { pmId: actor.id }, select: { id: true, name: true }, orderBy: { name: "asc" } })
        : Promise.resolve([]);

export async function createProject(actor: SessionUser, input: { name: string; key: string; description?: string | null; teamId?: string | null }) {
    if (input.teamId) await assertTeamAccess(actor, input.teamId);
    if (await prisma.project.findFirst({ where: { key: input.key } })) throw new HttpError(409, `Another project already uses the key ${input.key}. Choose a different one.`);
    return prisma.project.create({
        data: { name: input.name, key: input.key, description: input.description ?? null, teamId: input.teamId || null, ownerId: actor.id },
    });
}

/** The owner or a manager can edit. The key is fixed: every task number starts with it. */
export async function updateProject(actor: SessionUser, id: string, patch: { name?: string; description?: string | null; teamId?: string | null; ownerId?: string }) {
    const before = await prisma.project.findUnique({ where: { id } });
    if (!before) throw new HttpError(404, "Project not found.");
    if (before.ownerId !== actor.id && !isManager(actor)) throw new HttpError(403, "Only the project owner or a manager can edit this project.");
    const teamChanges = patch.teamId !== undefined && (patch.teamId || null) !== before.teamId;
    if (teamChanges && patch.teamId) await assertTeamAccess(actor, patch.teamId);
    await assertPeople([patch.ownerId]);
    return prisma.$transaction(async tx => {
        const project = await tx.project.update({
            where: { id },
            data: { name: patch.name, description: patch.description, teamId: teamChanges ? patch.teamId || null : undefined, ownerId: patch.ownerId },
        });
        if (patch.ownerId && patch.ownerId !== before.ownerId && patch.ownerId !== actor.id) {
            await notify(tx, patch.ownerId, "You own a project", `${actor.name ?? "A manager"} made you the owner of ${project.name}.`, "task");
        }
        await audit(tx, actor.id, "project.updated", "Project", id, { name: project.name, fields: Object.keys(patch) });
        return project;
    });
}

// ---------- Tasks (reads; writes live in tasks.ts) ----------

/** Stands for tasks without an assignee. */
export const NOBODY = "nobody";
/** `status` open is everything that isn't done. */
export type TaskFilter = { projectIds?: string[]; assigneeIds?: string[]; priorities?: TaskPriority[]; q?: string | null; status?: TaskStatus | "open" | null };

const lastChanged = sortedBy({ field: "updatedAt", dir: "desc", kind: "date" });

/** Tasks a page at a time, last changed first. `counts` cover every task that matches, whatever its status. */
export async function listTasks(filter: TaskFilter, page: PageInput = {}) {
    const { projectIds, assigneeIds, priorities, status } = filter;
    const q = filter.q?.trim() ? containsText(filter.q.trim()) : null;
    const where: Prisma.TaskWhereInput = {
        AND: [
            projectIds?.length ? { projectId: { in: projectIds } } : {},
            assigneeIds?.length ? { OR: [{ assigneeId: { in: assigneeIds } }, ...(assigneeIds.includes(NOBODY) ? [{ assigneeId: null }] : [])] } : {},
            priorities?.length ? { priority: { in: priorities } } : {},
            q ? { OR: [{ key: q }, { title: q }, { assignee: { name: q } }] } : {},
        ],
    };
    const [{ items, nextCursor }, counts] = await Promise.all([
        lastChanged.page(page, p => prisma.task.findMany({
            where: { AND: [where, status === "open" ? { status: { not: TaskStatus.DONE } } : status ? { status } : {}, p.after] },
            include: {
                project: true,
                assignee: PERSON,
                reporter: PERSON,
                _count: { select: { taskComments: true } },
            },
            orderBy: p.orderBy,
            take: p.take,
        })),
        prisma.task.groupBy({ by: ["status", "priority"], where, _count: { _all: true } }),
    ]);
    return { items, nextCursor, counts: counts.map(c => ({ status: c.status, priority: c.priority, count: c._count._all })) };
}

/** What someone still has to do, earliest due date first, at most 100, and how many there are in all. */
export async function openTasksOf(userId: string) {
    const where = { assigneeId: userId, status: { not: TaskStatus.DONE } };
    const [items, total] = await Promise.all([
        prisma.task.findMany({ where, select: { id: true, key: true, title: true, priority: true, dueDate: true, project: { select: { name: true } } }, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { priority: "desc" }, { updatedAt: "desc" }], take: 100 }),
        prisma.task.count({ where }),
    ]);
    return { items, total };
}

/** One task with its comments, newest first, and whether the caller may delete it. */
export async function getTask(actor: SessionUser, id: string) {
    const task = await prisma.task.findUnique({
        where: { id },
        include: {
            project: true,
            assignee: PERSON,
            reporter: PERSON,
            taskComments: { select: { id: true, content: true, createdAt: true, user: PERSON }, orderBy: { createdAt: "desc" } },
        },
    });
    if (!task) throw new HttpError(404, "Task not found. It may have been deleted.");
    return { ...task, canDelete: isManager(actor) || task.reporterId === actor.id || task.project.ownerId === actor.id };
}

/** Reporter, project owner or a manager can delete a task. */
export async function deleteTask(actor: SessionUser, id: string) {
    const task = await prisma.task.findUnique({ where: { id }, include: { project: { select: { ownerId: true } } } });
    if (!task) throw new HttpError(404, "Task not found.");
    if (!isManager(actor) && task.reporterId !== actor.id && task.project.ownerId !== actor.id) {
        throw new HttpError(403, "Only the reporter, project owner or a manager can delete this task.");
    }
    await prisma.task.delete({ where: { id } });
}

// ---------- Knowledge base ----------

/** Workspaces with their page titles. Text is loaded one page at a time. */
export const listWorkspaces = () =>
    prisma.workspace.findMany({
        select: {
            id: true, name: true, description: true, updatedAt: true,
            owner: { select: { id: true, name: true } },
            pages: { select: { id: true, title: true, parentId: true, updatedAt: true }, orderBy: { title: "asc" } },
        },
        orderBy: { name: "asc" },
    });

export const createWorkspace = (actor: SessionUser, input: { name: string; description?: string | null }) =>
    prisma.workspace.create({ data: { name: input.name, description: input.description ?? null, ownerId: actor.id } });

export async function createPage(actor: SessionUser, input: { title: string; content?: string; workspaceId: string; parentId?: string | null }) {
    const workspace = await prisma.workspace.findUnique({ where: { id: input.workspaceId } });
    if (!workspace) throw new HttpError(400, "Workspace not found.");
    if (input.parentId) {
        const parent = await prisma.page.findUnique({ where: { id: input.parentId } });
        if (!parent || parent.workspaceId !== input.workspaceId) throw new HttpError(400, "Parent page must be in the same workspace.");
    }
    return prisma.page.create({
        data: { title: input.title, content: input.content ?? "", workspaceId: input.workspaceId, parentId: input.parentId || null, authorId: actor.id },
    });
}

const mayEditPage = (actor: SessionUser, page: { authorId: string; workspace: { ownerId: string } }) =>
    page.authorId === actor.id || page.workspace.ownerId === actor.id || isManager(actor);

async function loadEditablePage(actor: SessionUser, id: string) {
    const page = await prisma.page.findUnique({ where: { id }, include: { workspace: { select: { ownerId: true } } } });
    if (!page) throw new HttpError(404, "Page not found. It may have been deleted.");
    if (!mayEditPage(actor, page)) throw new HttpError(403, "Only the author, the workspace owner or a manager can change this page.");
    return page;
}

export async function getPage(actor: SessionUser, id: string) {
    const found = await prisma.page.findUnique({ where: { id }, include: { workspace: { select: { ownerId: true } }, author: { select: { id: true, name: true } } } });
    if (!found) throw new HttpError(404, "Page not found. It may have been deleted.");
    const { workspace, ...page } = found;
    return { ...page, canEdit: mayEditPage(actor, { ...page, workspace }) };
}

/** Pages whose title or text contains the words, with the line around the first match. */
export async function searchPages(query: string) {
    const q = query.trim();
    if (q.length < 2) return [];
    const ci = { contains: q, mode: "insensitive" as const };
    const pages = await prisma.page.findMany({
        where: { OR: [{ title: ci }, { content: ci }] },
        select: { id: true, title: true, content: true, updatedAt: true, workspace: { select: { id: true, name: true } } },
        orderBy: { updatedAt: "desc" },
        take: 50,
    });
    return pages.map(({ content, ...p }) => {
        const text = (content ?? "").replace(/\s+/g, " ");
        const at = Math.max(0, text.toLowerCase().indexOf(q.toLowerCase()) - 60);
        return { ...p, excerpt: `${at > 0 ? "…" : ""}${text.slice(at, at + 180)}` };
    });
}

/**
 * `baseUpdatedAt` is the version the editor started from. A save over a newer version is refused,
 * so nobody's text is replaced without them knowing.
 */
export async function updatePage(actor: SessionUser, id: string, input: { title?: string; content?: string; parentId?: string | null; baseUpdatedAt?: string }) {
    const page = await loadEditablePage(actor, id);
    if (input.parentId) {
        const all = await prisma.page.findMany({ where: { workspaceId: page.workspaceId }, select: { id: true, parentId: true } });
        const parentOf = new Map(all.map(p => [p.id, p.parentId]));
        if (!parentOf.has(input.parentId)) throw new HttpError(400, "Parent page must be in the same workspace.");
        const seen = new Set<string>();
        for (let at: string | null | undefined = input.parentId; at && !seen.has(at); at = parentOf.get(at)) {
            if (at === page.id) throw new HttpError(400, "A page can’t be moved inside itself or one of its own subpages.");
            seen.add(at);
        }
    }
    const { count } = await prisma.page.updateMany({
        where: { id: page.id, ...(input.baseUpdatedAt ? { updatedAt: new Date(input.baseUpdatedAt) } : {}) },
        data: { title: input.title, content: input.content, parentId: input.parentId === undefined ? undefined : input.parentId || null },
    });
    if (count === 0) throw new HttpError(409, "Someone else saved this page while you were editing. Nothing was replaced.");
    return getPage(actor, page.id);
}

/** Child pages move up to the deleted page's parent. */
export async function deletePage(actor: SessionUser, id: string) {
    const page = await loadEditablePage(actor, id);
    await prisma.$transaction([
        prisma.page.updateMany({ where: { parentId: page.id }, data: { parentId: page.parentId } }),
        prisma.page.delete({ where: { id: page.id } }),
    ]);
}

// ---------- Notifications ----------

export const listNotifications = (actor: SessionUser) =>
    prisma.notification.findMany({ where: { userId: actor.id }, orderBy: { createdAt: "desc" }, take: 20 });

export async function markNotificationsRead(actor: SessionUser, id?: string | null) {
    if (id) await prisma.notification.updateMany({ where: { id, userId: actor.id }, data: { read: true } });
    else await prisma.notification.updateMany({ where: { userId: actor.id, read: false }, data: { read: true } });
}

export async function clearNotifications(actor: SessionUser, id?: string | null) {
    if (id) await prisma.notification.deleteMany({ where: { id, userId: actor.id } });
    else await prisma.notification.deleteMany({ where: { userId: actor.id } });
}

// ---------- Search ----------

export async function search(query: string) {
    if (!query || query.length < 2) return [];
    const ci = { contains: query, mode: "insensitive" as const };
    const [users, projects, tasks, workspaces, pages] = await Promise.all([
        prisma.user.findMany({ where: { isActive: true, OR: [{ name: ci }, { email: ci }] }, select: { id: true, name: true, role: true }, take: 5 }),
        prisma.project.findMany({ where: { OR: [{ name: ci }, { key: ci }] }, select: { id: true, name: true, key: true }, take: 5 }),
        prisma.task.findMany({ where: { OR: [{ title: ci }, { key: ci }] }, select: { id: true, title: true, key: true, type: true }, take: 5 }),
        prisma.workspace.findMany({ where: { name: ci }, select: { id: true, name: true }, take: 5 }),
        prisma.page.findMany({ where: { title: ci }, select: { id: true, title: true, workspace: { select: { name: true } } }, take: 5 }),
    ]);
    return [
        ...users.map(u => ({ id: u.id, label: u.name, category: "Employee", subLabel: u.role, href: `/employees/${u.id}` })),
        ...projects.map(p => ({ id: p.id, label: p.name, category: "Project", subLabel: p.key, href: `/tasks?project=${p.id}` })),
        ...tasks.map(t => ({ id: t.id, label: t.title, category: "Task", subLabel: t.key, href: `/tasks?task=${t.id}` })),
        ...workspaces.map(w => ({ id: w.id, label: w.name, category: "Workspace", href: `/docs?workspace=${w.id}` })),
        ...pages.map(p => ({ id: p.id, label: p.title, category: "Page", subLabel: p.workspace.name, href: `/docs?page=${p.id}` })),
    ];
}
