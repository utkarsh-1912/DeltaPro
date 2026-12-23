import type { OAuthGrant, Organization, Role } from "@prisma/client";
import { rootPrisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/api";
import { connectorFeature, hasFeature } from "@/server/plans";
import { isOurResource } from "./origin";
import { permittedScopes, type ScopeName } from "./scopes";

/** Which plan feature outside assistants need. */
export const assistantFeature = () => connectorFeature("mcp");

export type Access = { actor: SessionUser; org: Organization; permitted: ScopeName[]; clientAllowed: boolean };

/**
 * What a person may let a client do right now: the person's role, the organization's rule for the
 * client and the plan. Read from the database each time, so a change counts at once.
 * Null when the person or the organization can't use DeltaPro.
 */
export async function accessFor(userId: string, organizationId: string, clientId: string): Promise<Access | null> {
    const [user, rule] = await Promise.all([
        rootPrisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, email: true, name: true, isActive: true, organizationId: true, organization: true } }),
        rootPrisma.apiClientRule.findUnique({ where: { organizationId_clientId: { organizationId, clientId } } }),
    ]);
    const org = user?.organization;
    if (!user?.isActive || user.organizationId !== organizationId || !org || org.status !== "ACTIVE") return null;
    const feature = assistantFeature();
    const clientAllowed = !!rule?.allowed && (!feature || hasFeature(org.plan, feature));
    return {
        actor: { id: user.id, role: user.role as Role, email: user.email, name: user.name, organizationId },
        org,
        permitted: clientAllowed ? permittedScopes(user.role, rule.maxScopes) : [],
        clientAllowed,
    };
}

/** A grant that can still be used, with what it can do now. */
export async function liveGrant(grant: OAuthGrant): Promise<Access | null> {
    if (grant.revokedAt || !isOurResource(grant.resource)) return null;
    const access = await accessFor(grant.userId, grant.organizationId, grant.clientId);
    return access?.clientAllowed ? access : null;
}
