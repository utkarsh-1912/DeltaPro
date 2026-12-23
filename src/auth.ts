import NextAuth, { CredentialsSignin } from "next-auth"
import type { Adapter } from "next-auth/adapters"
import type { Provider } from "next-auth/providers"
import CredentialsProvider from "next-auth/providers/credentials"
import Google from "next-auth/providers/google"
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id"
import { PrismaAdapter } from "@auth/prisma-adapter"
import { Role } from "@prisma/client"
import { z } from "zod"
import { rootPrisma as prisma } from "@/lib/prisma"
import { authConfig } from "./auth.config"
import { HttpError } from "@/lib/errors"
import { regionOf } from "@/lib/region"
import { isBootstrapAdmin } from "@/lib/password"
import { clientIp } from "@/server/rate-limit"
import { authorizeSso, checkCredentials, passwordFingerprint } from "@/services/accounts"
import { linkTeamMembersToUser } from "@/lib/people"
import { getOrganization, resolveOrganizationForSignup } from "@/services/organizations"
import { runWithTenant } from "@/server/context"

const credentialsSchema = z.object({
    email: z.string().email().transform(e => e.toLowerCase().trim()),
    password: z.string().min(1),
});

// How often a signed-in session re-reads role / active flag from the database.
const ROLE_REFRESH_MS = 5 * 60 * 1000;

class TooManyAttempts extends CredentialsSignin {
    code = "rate_limited";
}

const providers: Provider[] = [
    CredentialsProvider({
        name: "Email and password",
        credentials: {
            email: { label: "Email", type: "email" },
            password: { label: "Password", type: "password" }
        },
        async authorize(raw, request) {
            const parsed = credentialsSchema.safeParse(raw);
            if (!parsed.success) return null;
            try {
                const user = await checkCredentials(parsed.data.email, parsed.data.password, clientIp(request.headers));
                return user && ({ id: user.id, email: user.email, name: user.name, image: user.image, role: user.role } as any);
            } catch (e) {
                if (e instanceof HttpError && e.status === 429) throw new TooManyAttempts();
                throw e;
            }
        }
    }),
];

// SSO providers are enabled by environment variables (Auth.js reads AUTH_GOOGLE_ID/SECRET
// and AUTH_MICROSOFT_ENTRA_ID_ID/SECRET/ISSUER automatically). Linking by email is safe only
// because authorizeSso() first rejects identities whose email isn't proven.
if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) {
    providers.push(Google({ allowDangerousEmailAccountLinking: true }));
}
if (process.env.AUTH_MICROSOFT_ENTRA_ID_ID && process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET) {
    providers.push(MicrosoftEntraID({
        issuer: process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER,
        allowDangerousEmailAccountLinking: true,
    }));
}

// Emails are stored in lower case; providers such as Entra may send mixed case.
const base = PrismaAdapter(prisma);
const adapter: Adapter = {
    ...base,
    getUserByEmail: email => base.getUserByEmail!(email.toLowerCase()),
    createUser: user => base.createUser!({ ...user, email: user.email.toLowerCase() }),
};

export const { handlers, signIn, signOut, auth } = NextAuth({
    ...authConfig,
    adapter,
    providers,
    callbacks: {
        ...authConfig.callbacks,
        async signIn({ user, account, profile }) {
            if (account?.provider === "credentials") return true;
            return authorizeSso(account?.provider, user.email, profile as Record<string, unknown> | undefined);
        },
        async jwt(params) {
            const token = await authConfig.callbacks.jwt(params);
            const refreshedAt = (token as any).refreshedAt as number | undefined;
            if (params.user || params.trigger === "update" || !refreshedAt || Date.now() - refreshedAt > ROLE_REFRESH_MS) {
                if (!token.id) return null;
                const select = { name: true, role: true, isActive: true, email: true, emailVerified: true, passwordHash: true, organizationId: true } as const;
                let dbUser = await prisma.user.findUnique({ where: { id: token.id as string }, select });
                if (!dbUser || !dbUser.isActive) return null;
                // A changed or removed password ends sessions opened before the change.
                const fingerprint = passwordFingerprint(dbUser.passwordHash);
                const opened = (token as any).pw as string | undefined;
                if (!params.user && opened !== undefined && opened !== fingerprint) return null;
                (token as any).pw = fingerprint;
                // Accounts listed in AUTH_ADMIN_EMAILS are promoted once they have proven the address.
                if (dbUser.role !== Role.ADMIN && dbUser.emailVerified && isBootstrapAdmin(dbUser.email)) {
                    dbUser = await prisma.user.update({ where: { id: token.id as string }, data: { role: Role.ADMIN }, select });
                }
                const org = dbUser.organizationId ? await getOrganization(dbUser.organizationId) : null;
                token.role = dbUser.role;
                token.name = dbUser.name;
                const t = token as any;
                t.organizationId = dbUser.organizationId;
                t.orgName = org?.name ?? null;
                t.plan = org?.plan ?? null;
                t.region = org ? regionOf(org) : null;
                t.refreshedAt = Date.now();
            }
            return token;
        },
    },
    events: {
        // Fires for users created by an SSO provider through the Prisma adapter.
        async createUser({ user }) {
            if (!user.id || !user.email) return;
            // SSO sign-up: join the organization that owns this email domain, or start a new one.
            const { organization, role } = await resolveOrganizationForSignup(user.email);
            await prisma.user.update({
                where: { id: user.id },
                data: { organizationId: organization.id, emailVerified: new Date(), role: isBootstrapAdmin(user.email) ? Role.ADMIN : role },
            });
            await runWithTenant(organization.id, () => linkTeamMembersToUser(user.id!, user.email));
        },
    },
})
