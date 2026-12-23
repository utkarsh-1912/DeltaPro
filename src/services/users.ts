import { Prisma, Role, WorkerType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit, type Db } from "@/lib/activity";
import { HttpError, canActOnUser, isPeopleAdmin, type SessionUser } from "@/lib/api";
import { hashPassword } from "@/lib/password";
import { linkTeamMembersToUser } from "@/lib/people";
import { containsText, sortedBy, type PageInput } from "@/lib/paging";
import { countryName, isTimezone, type Region } from "@/lib/region";
import { emitEvent, scheduleDispatch, type EventType } from "@/integrations/events";
import { currentOrgId, requireOrgId } from "@/server/context";
import { hasFeature } from "@/server/plans";
import { assertSeatAvailable, getOrganization } from "./organizations";
import { orgRegion } from "./region";
import { assertPeople, person } from "./shared";

const USER_INCLUDE = {
    profile: { include: { location: { select: { id: true, name: true, country: true, timezone: true, workDays: true } } } },
    manager: { select: { id: true, name: true, email: true } },
} satisfies Prisma.UserInclude;
type FullUser = Prisma.UserGetPayload<{ include: typeof USER_INCLUDE }>;

/**
 * A person as the directory shows them. Fields are listed one by one, so a new column stays private
 * until someone adds it here. `full` adds what only the person, their manager and HR may see.
 */
function toPerson(u: FullUser, org: Region, full: boolean) {
    const p = u.profile;
    return {
        id: u.id,
        name: u.name,
        email: u.email,
        image: u.image,
        role: u.role,
        isActive: u.isActive,
        managerId: u.managerId,
        manager: u.manager,
        country: p?.location?.country ?? org.country,
        timezone: p?.timezone ?? p?.location?.timezone ?? org.timezone,
        workDays: p?.location?.workDays ?? org.workDays,
        weeklyHours: org.weeklyHours,
        profile: p && {
            employeeId: p.employeeId,
            department: p.department,
            designation: p.designation,
            phoneNumber: p.phoneNumber,
            workerType: p.workerType,
            locationId: p.locationId,
            location: p.location && { id: p.location.id, name: p.location.name },
            timezone: p.timezone,
            status: p.status,
        },
        ...(full ? { erasedAt: u.erasedAt, dateOfJoining: p?.dateOfJoining ?? null, emergencyContact: p?.emergencyContact ?? null } : {}),
    };
}

async function emitUser(db: Db, type: EventType, u: FullUser, actor: SessionUser | null, origin?: string | null) {
    await emitEvent(db, {
        type,
        subject: { type: "User", id: u.id },
        actor,
        origin,
        data: {
            user: { ...person(u), role: u.role, isActive: u.isActive, employeeId: u.profile?.employeeId, department: u.profile?.department, designation: u.profile?.designation },
            manager: person(u.manager),
        },
    });
}

/** Generates EMP-0001 style ids when none is given. */
async function nextEmployeeId(db: Db): Promise<string> {
    const count = await db.employeeProfile.count();
    for (let n = count + 1; n < count + 1000; n++) {
        const id = `EMP-${String(n).padStart(4, "0")}`;
        if (!(await db.employeeProfile.findFirst({ where: { employeeId: id } }))) return id;
    }
    return `EMP-${Date.now()}`;
}

export type EmployeeInput = {
    email: string;
    name?: string | null;
    role?: Role;
    password?: string | null;
    managerId?: string | null;
    employeeId?: string | null;
    department?: string | null;
    designation?: string | null;
    phoneNumber?: string | null;
    emergencyContact?: string | null;
    workerType?: WorkerType;
    locationId?: string | null;
    /** Overrides the location's timezone, for people who work from somewhere else. */
    timezone?: string | null;
};

/** A location id sent by a client must be one of this organization's: the foreign key alone would accept anyone's. */
async function assertPlace(input: Pick<EmployeeInput, "locationId" | "timezone">) {
    if (input.locationId && !(await prisma.location.count({ where: { id: input.locationId } }))) throw new HttpError(400, "That location is not in your organization.");
    if (input.timezone && !isTimezone(input.timezone)) throw new HttpError(400, "Choose a timezone from the list, such as Africa/Nairobi.");
}

/** Says which value clashed instead of a general "already exists". */
function clashError(e: unknown): unknown {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== "P2002") return e;
    return new HttpError(409, "That email or employee ID is already in use. Check the directory, or use a different one.");
}

export async function createEmployee(actor: SessionUser | null, input: EmployeeInput, opts: { origin?: string | null; emailVerified?: boolean } = {}) {
    const orgId = currentOrgId();
    if (orgId) await assertSeatAvailable(orgId);
    const email = input.email.toLowerCase().trim();
    if (input.role === Role.ADMIN && actor && actor.role !== Role.ADMIN) throw new HttpError(403, "Only an admin can create another admin.");
    await assertPeople([input.managerId]);
    await assertPlace(input);
    const user = await prisma.$transaction(async tx => {
        const created = await tx.user.create({
            data: {
                email,
                name: input.name ?? email.split("@")[0],
                // AUTH_ADMIN_EMAILS is applied only once the person has proven the address (see auth.ts).
                role: input.role ?? Role.USER,
                emailVerified: opts.emailVerified ? new Date() : null,
                passwordHash: input.password ? await hashPassword(input.password) : null,
                managerId: input.managerId || null,
                profile: {
                    create: {
                        organizationId: requireOrgId(),
                        employeeId: input.employeeId || (await nextEmployeeId(tx)),
                        department: input.department ?? null,
                        designation: input.designation ?? null,
                        phoneNumber: input.phoneNumber ?? null,
                        emergencyContact: input.emergencyContact ?? null,
                        workerType: input.workerType ?? WorkerType.EMPLOYEE,
                        locationId: input.locationId || null,
                        timezone: input.timezone || null,
                    },
                },
            },
            include: USER_INCLUDE,
        });
        await linkTeamMembersToUser(created.id, created.email, tx);
        await emitUser(tx, "user.created", created, actor, opts.origin);
        await audit(tx, actor?.id, "user.created", "User", created.id, { role: created.role, origin: opts.origin ?? null });
        return created;
    }).catch(e => { throw clashError(e); });
    scheduleDispatch();
    return user;
}

export type EmployeePatch = Partial<Omit<EmployeeInput, "email" | "password">> & { isActive?: boolean; status?: string };

export async function updateEmployee(actor: SessionUser | null, userId: string, patch: EmployeePatch, opts: { origin?: string | null } = {}) {
    const before = await prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
    if (!before) throw new HttpError(404, "Employee not found.");
    const isActive = patch.isActive ?? (patch.status ? !["INACTIVE", "TERMINATED"].includes(patch.status) : undefined);
    const profileStatus = patch.status ?? (isActive === undefined || isActive === before.isActive ? undefined : isActive ? "ACTIVE" : "INACTIVE");
    if (actor) {
        if (patch.role !== undefined && patch.role !== before.role && actor.role !== Role.ADMIN) throw new HttpError(403, "Only an admin can change roles.");
        if (isActive === false && actor.id === userId) throw new HttpError(409, "You cannot deactivate yourself.");
    }
    if (patch.managerId && patch.managerId === userId) throw new HttpError(400, "An employee cannot manage themselves.");

    await assertPeople([patch.managerId]);
    await assertPlace(patch);
    if (before.erasedAt) throw new HttpError(409, "This person's data was erased. Their record can't be changed.");

    if (isActive === true && !before.isActive) {
        const orgId = currentOrgId();
        if (orgId) await assertSeatAvailable(orgId);
    }
    const losesAdmin = before.role === Role.ADMIN && before.isActive && ((patch.role !== undefined && patch.role !== Role.ADMIN) || isActive === false);
    const user = await prisma.$transaction(async tx => {
        if (actor && losesAdmin) {
            // One at a time, so two admins can't remove each other at the same moment.
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`admins:${requireOrgId()}`}))`;
            if (!(await tx.user.count({ where: { role: Role.ADMIN, isActive: true, id: { not: userId } } }))) {
                throw new HttpError(409, actor.id === userId ? "You are the last admin. Promote someone else first." : "This is the last admin. Promote someone else first.");
            }
        }
        const updated = await tx.user.update({
            where: { id: userId },
            data: {
                name: patch.name ?? undefined,
                role: patch.role ?? undefined,
                managerId: patch.managerId === undefined ? undefined : patch.managerId || null,
                isActive,
                profile: {
                    upsert: {
                        create: {
                            organizationId: requireOrgId(),
                            employeeId: patch.employeeId || (await nextEmployeeId(tx)),
                            department: patch.department ?? null,
                            designation: patch.designation ?? null,
                            phoneNumber: patch.phoneNumber ?? null,
                            emergencyContact: patch.emergencyContact ?? null,
                            workerType: patch.workerType ?? WorkerType.EMPLOYEE,
                            locationId: patch.locationId || null,
                            timezone: patch.timezone || null,
                            status: profileStatus ?? "ACTIVE",
                        },
                        update: {
                            // undefined leaves a value alone; null clears it.
                            employeeId: patch.employeeId || undefined,
                            department: patch.department,
                            designation: patch.designation,
                            phoneNumber: patch.phoneNumber,
                            emergencyContact: patch.emergencyContact,
                            workerType: patch.workerType,
                            locationId: patch.locationId === undefined ? undefined : patch.locationId || null,
                            timezone: patch.timezone === undefined ? undefined : patch.timezone || null,
                            status: profileStatus,
                        },
                    },
                },
            },
            include: USER_INCLUDE,
        });
        if (isActive === false && before.isActive) {
            await tx.session.deleteMany({ where: { userId } });
            await tx.oAuthGrant.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
            await emitUser(tx, "user.deactivated", updated, actor, opts.origin);
        } else {
            await emitUser(tx, "user.updated", updated, actor, opts.origin);
        }
        if (patch.role && patch.role !== before.role) {
            await audit(tx, actor?.id, "user.role_changed", "User", userId, { from: before.role, to: patch.role });
        }
        if (patch.workerType && patch.workerType !== before.profile?.workerType) {
            await audit(tx, actor?.id, "user.worker_type_changed", "User", userId, { from: before.profile?.workerType ?? null, to: patch.workerType });
        }
        return updated;
    }).catch(e => { throw clashError(e); });
    scheduleDispatch();
    return user;
}

/** Directory sync (HRIS, SCIM): create or update by email, resolving the manager by email. */
export async function upsertFromDirectory(cmd: {
    email: string; name?: string; employeeId?: string; department?: string; designation?: string; phoneNumber?: string; managerEmail?: string; active?: boolean;
}, origin: string) {
    const email = cmd.email.toLowerCase().trim();
    const manager = cmd.managerEmail ? await prisma.user.findFirst({ where: { email: { equals: cmd.managerEmail, mode: "insensitive" } }, select: { id: true } }) : null;
    const existing = await prisma.user.findUnique({ where: { email } });
    if (cmd.employeeId) {
        const clash = await prisma.employeeProfile.findFirst({ where: { employeeId: cmd.employeeId } });
        if (clash && clash.userId !== existing?.id) cmd = { ...cmd, employeeId: undefined };
    }
    if (!existing) {
        const created = await createEmployee(null, { email, name: cmd.name, employeeId: cmd.employeeId, department: cmd.department, designation: cmd.designation, phoneNumber: cmd.phoneNumber, managerId: manager?.id }, { origin });
        return { created: true, user: created };
    }
    const updated = await updateEmployee(null, existing.id, {
        name: cmd.name, employeeId: cmd.employeeId, department: cmd.department, designation: cmd.designation, phoneNumber: cmd.phoneNumber,
        managerId: manager ? manager.id : undefined, isActive: cmd.active ?? undefined,
    }, { origin });
    return { created: false, user: updated };
}

// ---------- Directory reads ----------

const byName = sortedBy({ field: "name", dir: "asc", kind: "nullable" });
/** Everyone the actor may find: HR/ADMIN also see inactive people; everyone else sees active employees. */
const visibleTo = (actor: SessionUser): Prisma.UserWhereInput => (isPeopleAdmin(actor) ? {} : { isActive: true });

/** The department filter's value for people without one. */
export const NO_DEPARTMENT = "unset";
export type DirectoryFilter = { q?: string | null; department?: string | null; country?: string | null; workerType?: WorkerType | null; status?: string | null };

/** People without a location count as being in the organization's country. */
const inCountries = (codes: string[], org: Region): Prisma.UserWhereInput =>
    ({ OR: [{ profile: { location: { country: { in: codes } } } }, ...(codes.includes(org.country) ? [{ profile: null }, { profile: { locationId: null } }] : [])] });

/** The status people see: someone inactive has either left (TERMINATED) or is INACTIVE, whatever else their profile says. */
function withStatus(status: string): Prisma.UserWhereInput {
    const profile = { profile: { status } };
    return {
        OR: [
            { isActive: true, ...profile },
            ...(status === "ACTIVE" ? [{ isActive: true, profile: null }] : []),
            ...(status === "TERMINATED" ? [{ isActive: false, ...profile }] : []),
            ...(status === "INACTIVE" ? [{ isActive: false, OR: [{ profile: null }, { profile: { status: { not: "TERMINATED" } } }] }] : []),
        ],
    };
}

/** Every word has to appear in the person's name, email, job title, department, ID, location or country. */
async function matchingWords(q: string, org: Region): Promise<Prisma.UserWhereInput[]> {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
    if (!words.length) return [];
    const countries = [...new Set([org.country, ...(await prisma.location.findMany({ select: { country: true } })).map(l => l.country)])];
    return words.map(w => {
        const has = containsText(w);
        const named = countries.filter(c => countryName(c, org.locale).toLowerCase().includes(w));
        return {
            OR: [
                { name: has }, { email: has }, ...(named.length ? [inCountries(named, org)] : []),
                { profile: { OR: [{ designation: has }, { department: has }, { employeeId: has }, { location: { name: has } }] } },
            ],
        };
    });
}

/** The directory, a page at a time by name. `total` counts everyone who matches. */
export async function listEmployees(actor: SessionUser, f: DirectoryFilter = {}, page: PageInput = {}) {
    const region = await orgRegion();
    const where: Prisma.UserWhereInput = {
        AND: [
            visibleTo(actor),
            f.department === NO_DEPARTMENT ? { OR: [{ profile: null }, { profile: { department: null } }, { profile: { department: "" } }] } : f.department ? { profile: { department: f.department } } : {},
            f.country ? inCountries([f.country], region) : {},
            f.workerType ? { OR: [{ profile: { workerType: f.workerType } }, ...(f.workerType === WorkerType.EMPLOYEE ? [{ profile: null }] : [])] } : {},
            f.status ? withStatus(f.status) : {},
            ...(await matchingWords(f.q ?? "", region)),
        ],
    };
    const [{ items, nextCursor }, total] = await Promise.all([
        byName.page(page, q => prisma.user.findMany({ where: { AND: [where, q.after] }, include: USER_INCLUDE, orderBy: q.orderBy, take: q.take })),
        prisma.user.count({ where }),
    ]);
    return { items: items.map(u => toPerson(u, region, isPeopleAdmin(actor))), nextCursor, total };
}

/** What the directory can be filtered by, taken from the people the actor may find, and how many there are. */
export async function directoryFilters(actor: SessionUser) {
    const user = visibleTo(actor);
    const [org, total, departments, places, elsewhere, profiles, bare] = await Promise.all([
        orgRegion(),
        prisma.user.count({ where: user }),
        prisma.employeeProfile.groupBy({ by: ["department"], where: { user } }),
        prisma.location.findMany({ where: { people: { some: { user } } }, select: { country: true }, distinct: ["country"] }),
        prisma.user.count({ where: { AND: [user, { OR: [{ profile: null }, { profile: { locationId: null } }] }] } }),
        Promise.all([true, false].map(async isActive => (await prisma.employeeProfile.groupBy({ by: ["status"], where: { user: { AND: [user, { isActive }] } } })).map(s => (isActive || s.status === "TERMINATED" ? s.status : "INACTIVE")))),
        prisma.user.groupBy({ by: ["isActive"], where: { AND: [user, { profile: null }] } }),
    ]);
    const named = departments.flatMap(d => d.department || []).sort();
    return {
        total,
        departments: named.length < departments.length || bare.length ? [...named, NO_DEPARTMENT] : named,
        countries: [...new Set([...places.map(p => p.country), ...(elsewhere ? [org.country] : [])])],
        statuses: [...new Set([...profiles.flat(), ...bare.map(b => (b.isActive ? "ACTIVE" : "INACTIVE"))])],
    };
}

/** Everyone the actor may find, complete but with only what a list to choose from needs. */
export const peopleOptions = (actor: SessionUser) =>
    prisma.user.findMany({ where: visibleTo(actor), select: { id: true, name: true, email: true, image: true, isActive: true, managerId: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });

/** One person, with only what the viewer may see, and `can` for the sections open to them. */
export async function getEmployee(actor: SessionUser, id: string) {
    const admin = isPeopleAdmin(actor);
    const [region, org, close, user] = await Promise.all([
        orgRegion(),
        getOrganization(actor.organizationId),
        canActOnUser(actor, id),
        prisma.user.findUnique({
            where: { id },
            include: { ...USER_INCLUDE, subordinates: { where: { isActive: true }, select: { id: true, name: true, email: true, image: true }, orderBy: { name: "asc" } } },
        }),
    ]);
    if (!user || (!user.isActive && !close)) throw new HttpError(404, "Employee not found.");
    return {
        ...toPerson(user, region, close),
        subordinates: user.subordinates,
        can: {
            seePrivate: close,
            seePay: (admin || actor.id === id) && hasFeature(org?.plan, "payroll"),
        },
    };
}

/** Admin-only password reset for people without email access. */
export async function setPassword(actor: SessionUser, userId: string, password: string) {
    if (actor.role !== Role.ADMIN) throw new HttpError(403, "Only an admin can set passwords.");
    await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(password) } });
    await audit(prisma, actor.id, "user.password_set", "User", userId);
}
