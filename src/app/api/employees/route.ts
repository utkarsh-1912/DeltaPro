import { z } from "zod";
import { Role, WorkerType } from "@prisma/client";
import { PEOPLE_ADMIN_ROLES, parseBody, route } from "@/lib/api";
import { pageInput } from "@/lib/paging";
import { PASSWORD_MIN_LENGTH } from "@/lib/password";
import { createEmployee, getEmployee, listEmployees } from "@/services/users";

export const dynamic = "force-dynamic";

/** Directory. HR/ADMIN also get inactive people; everyone else sees active employees, without private details.
 * ?q &department &country &workerType &status &cursor &limit. For a list to choose a person from, use /api/employees/options. */
export const GET = route(async ({ req, user }) => {
    const p = new URL(req.url).searchParams;
    const workerType = z.nativeEnum(WorkerType).nullable().parse(p.get("workerType"));
    return listEmployees(user, { q: p.get("q"), department: p.get("department"), country: p.get("country"), workerType, status: p.get("status") }, pageInput(req.url));
});

const schema = z.object({
    email: z.string().email(),
    name: z.string().trim().min(1).max(100),
    role: z.nativeEnum(Role).default(Role.USER),
    password: z.string().min(PASSWORD_MIN_LENGTH).max(200).optional().or(z.literal("")),
    managerId: z.string().nullable().optional(),
    employeeId: z.string().trim().max(40).optional().or(z.literal("")),
    department: z.string().trim().max(100).nullable().optional(),
    designation: z.string().trim().max(100).nullable().optional(),
    phoneNumber: z.string().trim().max(40).nullable().optional(),
    workerType: z.nativeEnum(WorkerType).optional(),
    locationId: z.string().nullable().optional(),
    timezone: z.string().trim().max(64).nullable().optional(),
});

/**
 * Create an employee. Without a password they sign in with SSO or use "Forgot password"
 * (the welcome email from the email connector links there).
 */
export const POST = route(async ({ req, user }) => {
    const body = await parseBody(req, schema);
    const created = await createEmployee(user, { ...body, password: body.password || null, employeeId: body.employeeId || null });
    return Response.json(await getEmployee(user, created.id), { status: 201 });
}, { roles: PEOPLE_ADMIN_ROLES });
