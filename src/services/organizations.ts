import { Plan, Role, type Organization } from "@prisma/client";
import { rootPrisma, prisma, type Db } from "@/lib/prisma";
import { HttpError } from "@/lib/errors";
import { FEATURE_LABELS, LIVE_SUBSCRIPTION, PLANS, seatLimitOf } from "@/server/plans";
import { audit } from "@/lib/activity";
import { countryInfo, type Region } from "@/lib/region";
import { assertRegion } from "./shared";

const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; org: Organization }>();

/** Organization by id, cached briefly per server instance (plan checks run on every request). */
export async function getOrganization(id: string): Promise<Organization | null> {
    const hit = cache.get(id);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.org;
    const org = await rootPrisma.organization.findUnique({ where: { id } });
    if (org) cache.set(id, { at: Date.now(), org });
    return org;
}

/** The organization as it is now, for this server and whoever asks it next. */
export async function freshOrganization(id: string) {
    cache.delete(id);
    return getOrganization(id);
}

/** Makes other plan changes to this organization wait until the transaction ends. */
export const lockOrganization = (tx: Pick<Db, "$queryRaw">, id: string) => tx.$queryRaw`SELECT 1 FROM "Organization" WHERE "id" = ${id} FOR UPDATE`;

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "org";

const PUBLIC_EMAIL_DOMAINS = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "proton.me", "protonmail.com", "rediffmail.com"]);

export const emailDomain = (email: string) => email.split("@")[1]?.toLowerCase() ?? "";
export const isPublicDomain = (domain: string) => PUBLIC_EMAIL_DOMAINS.has(domain);

async function uniqueSlug(base: string): Promise<string> {
    let slug = slugify(base);
    for (let i = 2; await rootPrisma.organization.findUnique({ where: { slug } }); i++) slug = `${slugify(base)}-${i}`;
    return slug;
}

/** What someone picks at sign-up. The country's usual values fill in whatever they leave out. */
export type SignupRegion = Partial<Pick<Region, "country" | "currency" | "timezone" | "locale">>;

function startingRegion(picked: SignupRegion) {
    const c = countryInfo(picked.country);
    if (!c) return {};
    return { country: c.code, currency: picked.currency ?? c.currency, timezone: picked.timezone ?? c.timezone, locale: picked.locale ?? c.locale, workDays: c.workDays, weekStart: c.weekStart, regionSetAt: new Date() };
}

/** Starting values only. Every organization is told to check them against its own law and contracts. */
const STARTER_POLICIES = [
    { code: "VACATION", name: "Vacation", days: 20, paid: true },
    { code: "SICK", name: "Sick leave", days: 10, paid: true },
    { code: "UNPAID", name: "Unpaid leave", days: 0, paid: false },
];

/** The organization and its starter leave policies, written together. */
export async function createOrganization(name: string, opts: { domain?: string | null; plan?: Plan; region?: SignupRegion } = {}) {
    const domain = opts.domain && !isPublicDomain(opts.domain) ? opts.domain : null;
    const domainTaken = domain ? await rootPrisma.organization.findUnique({ where: { domain } }) : null;
    return rootPrisma.organization.create({
        data: {
            name: name.trim(),
            slug: await uniqueSlug(name),
            domain: domainTaken ? null : domain,
            plan: opts.plan ?? Plan.STARTER,
            ...startingRegion(opts.region ?? {}),
            leavePolicies: { create: STARTER_POLICIES },
        },
    });
}

/** Removes an organization that never got its first person. Fails if anything else belongs to it. */
export async function discardEmptyOrganization(id: string) {
    await rootPrisma.$transaction([
        rootPrisma.leavePolicy.deleteMany({ where: { organizationId: id } }),
        rootPrisma.organization.delete({ where: { id } }),
    ]);
    cache.delete(id);
}

/**
 * Where a brand-new account lands: an existing organization that allows its email domain to
 * join (as USER), otherwise a new organization where the person is the first ADMIN.
 */
export async function resolveOrganizationForSignup(email: string, companyName?: string | null, region?: SignupRegion) {
    const domain = emailDomain(email);
    if (domain && !isPublicDomain(domain)) {
        const existing = await rootPrisma.organization.findFirst({ where: { domain, allowDomainJoin: true, status: "ACTIVE" } });
        if (existing) {
            await assertSeatAvailable(existing.id);
            return { organization: existing, role: Role.USER, created: false };
        }
    }
    const name = companyName?.trim() || (domain && !isPublicDomain(domain) ? domain.split(".")[0].replace(/^./, c => c.toUpperCase()) : `${email.split("@")[0]}'s workspace`);
    const organization = await createOrganization(name, { domain, region });
    return { organization, role: Role.ADMIN, created: true };
}

export async function seatsUsed(orgId: string, db: Pick<Db, "user"> = rootPrisma as unknown as Db): Promise<number> {
    return db.user.count({ where: { organizationId: orgId, isActive: true } });
}

/** Pass the transaction that adds the person: it then holds the organization, so two at once can't share the last seat. */
export async function assertSeatAvailable(orgId: string, tx?: Pick<Db, "$queryRaw" | "organization" | "user">) {
    if (tx) await lockOrganization(tx, orgId);
    const org = tx ? await tx.organization.findUnique({ where: { id: orgId } }) : await getOrganization(orgId);
    if (!org) throw new HttpError(404, "Organization not found.");
    const limit = seatLimitOf(org);
    if (limit !== null && (await seatsUsed(orgId, tx)) >= limit) {
        throw new HttpError(402, `${org.name} has used all ${limit} seats on the ${PLANS[org.plan].name} plan. Upgrade or deactivate someone first.`);
    }
}

const PLAN_ORDER: Plan[] = [Plan.STARTER, Plan.GROWTH, Plan.ENTERPRISE];

/** People who run DeltaPro itself: PLATFORM_ADMIN_EMAILS, with a confirmed address. */
async function isPlatformOperator(userId: string) {
    const list = (process.env.PLATFORM_ADMIN_EMAILS || "").split(",").map(e => e.trim().toLowerCase()).filter(Boolean);
    const me = list.length ? await rootPrisma.user.findUnique({ where: { id: userId }, select: { email: true, emailVerified: true } }) : null;
    return !!me?.emailVerified && list.includes(me.email?.toLowerCase() ?? "");
}

export type OrganizationPatch = Partial<Pick<Organization, "name" | "domain" | "allowDomainJoin"> & Region> & { plan?: Plan; attendanceLop?: boolean };

export async function updateOrganization(actor: { id: string; role: Role }, orgId: string, { attendanceLop, ...patch }: OrganizationPatch) {
    if (actor.role !== Role.ADMIN) throw new HttpError(403, "Only an admin can change organization settings.");
    const before = await rootPrisma.organization.findUnique({ where: { id: orgId } });
    if (!before) throw new HttpError(404, "Organization not found.");
    assertRegion(patch);
    if (patch.domain) {
        patch.domain = patch.domain.toLowerCase().replace(/^@/, "");
        if (isPublicDomain(patch.domain)) throw new HttpError(400, "Use your company's own domain, not a public email provider.");
        const taken = await rootPrisma.organization.findFirst({ where: { domain: patch.domain, id: { not: orgId } } });
        if (taken) throw new HttpError(409, "Another organization already uses this domain.");
    }
    // Claiming a domain decides who may join this organization, so only its proven owner's address counts.
    const domain = patch.domain === undefined ? before.domain : patch.domain;
    if (domain && (domain !== before.domain || (patch.allowDomainJoin && !before.allowDomainJoin))) {
        const me = await rootPrisma.user.findUnique({ where: { id: actor.id }, select: { email: true, emailVerified: true } });
        if (!me?.emailVerified || emailDomain(me.email ?? "") !== domain) {
            throw new HttpError(403, `To use ${domain}, sign in as an admin with a confirmed @${domain} address.`);
        }
    }
    if (patch.plan && patch.plan !== before.plan) {
        // Paid plans come from a subscription (services/billing.ts). By hand, only the platform operator moves an organization up.
        if (PLAN_ORDER.indexOf(patch.plan) > PLAN_ORDER.indexOf(before.plan) && !(await isPlatformOperator(actor.id))) {
            throw new HttpError(402, `Contact us to move to the ${PLANS[patch.plan].name} plan.`);
        }
        const limit = PLANS[patch.plan].seats;
        const used = await seatsUsed(orgId);
        if (limit !== null && used > limit) throw new HttpError(409, `The ${PLANS[patch.plan].name} plan allows ${limit} seats and you have ${used} active people.`);
    }
    const updated = await rootPrisma.$transaction(async tx => {
        if (patch.plan && patch.plan !== before.plan) {
            await lockOrganization(tx, orgId);
            const paid = await tx.subscription.count({ where: { organizationId: orgId, status: { in: LIVE_SUBSCRIPTION } } });
            if (paid) throw new HttpError(409, "A subscription pays for this plan. Change or cancel the subscription instead.");
        }
        return tx.organization.update({ where: { id: orgId }, data: { ...patch, ...(patch.country ? { regionSetAt: new Date() } : {}), ...(attendanceLop === undefined ? {} : { payrollSettings: { ...((before.payrollSettings as object | null) ?? {}), attendanceLop } }) } });
    });
    cache.delete(orgId);
    await audit(prisma, actor.id, patch.plan && patch.plan !== before.plan ? "organization.plan_changed" : "organization.updated", "Organization", orgId, { from: before.plan, ...patch, ...(attendanceLop === undefined ? {} : { attendanceLop }) });
    return updated;
}

/** What the Organization settings screen shows: the org, its plan, seats and the plan catalogue. */
export async function organizationOverview(org: Organization) {
    const used = await seatsUsed(org.id);
    const { payrollSettings, ...organization } = org;
    return {
        organization: { ...organization, attendanceLop: !!(payrollSettings as { attendanceLop?: boolean } | null)?.attendanceLop },
        plan: PLANS[org.plan],
        seats: { used, limit: seatLimitOf(org) },
        plans: Object.values(PLANS),
        featureLabels: FEATURE_LABELS,
    };
}
