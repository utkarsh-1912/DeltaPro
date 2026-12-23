import { createHash, randomBytes } from "node:crypto";
import { rootPrisma } from "@/lib/prisma";
import { HttpError } from "@/lib/errors";
import { hashPassword, isAllowedDomain, isBootstrapAdmin, verifyPassword } from "@/lib/password";
import { ssoEmailIsVerified } from "@/lib/sso";
import { runAsSystem, runWithTenant } from "@/server/context";
import { LIMITS, clear, enforce } from "@/server/rate-limit";
import { platformEmailReady, sendDirectEmail } from "@/integrations/connectors/email";
import { signToken, verifyToken } from "@/integrations/crypto";
import { appBaseUrl } from "@/integrations/http";
import { createEmployee } from "./users";
import { discardEmptyOrganization, resolveOrganizationForSignup, type SignupRegion } from "./organizations";
import { assertRegion } from "./shared";
import { Role } from "@prisma/client";

const TOKEN_TTL_MS = 60 * 60 * 1000;
const SIGNUP_TTL_SECONDS = 24 * 60 * 60;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

const findByEmail = (email: string) => rootPrisma.user.findUnique({ where: { email: email.toLowerCase() } });

export const signupAllowed = () => process.env.AUTH_ALLOW_SIGNUP !== "false";

function assertSignupAllowed(email: string) {
    if (!signupAllowed()) throw new HttpError(403, "Sign-up is turned off. Ask your administrator for an account.");
    if (!isAllowedDomain(email)) throw new HttpError(403, "Use your company email address to sign up.");
}

// ---------- Sign in ----------

// Compared against when an account is missing, so response time doesn't reveal which emails exist.
let decoy: Promise<string> | null = null;

/** Checks an email and password with rate limits. Null means wrong credentials; throws 429 when limited. */
export async function checkCredentials(email: string, password: string, ip: string | null) {
    const pair = ip ? `${email}|${ip}` : email;
    await enforce([LIMITS.signInAccountIp, pair], [LIMITS.signInIp, ip], [LIMITS.signInAccount, email]);
    const user = await findByEmail(email);
    const ok = await verifyPassword(password, user?.passwordHash ?? (await (decoy ??= hashPassword("decoy"))));
    if (!ok || !user?.isActive || !user.passwordHash) return null;
    await clear(LIMITS.signInAccountIp, pair);
    return user;
}

// ---------- Sign up ----------

type SignupClaim = { purpose: "signup"; email: string; name: string; company?: string; region?: SignupRegion };

/**
 * Step 1 of sign-up: email a signed link. Nothing is created yet, so an address nobody has proven
 * they own never gets an account, a role, an organization or a domain. No password is taken here:
 * whoever opens the link chooses it. The reply is the same whether or not the email has an account.
 */
export async function requestSignup(input: { name: string; email: string; company?: string; region?: SignupRegion }, ip: string | null) {
    assertSignupAllowed(input.email);
    assertRegion(input.region ?? {});
    if (process.env.NODE_ENV === "production" && !platformEmailReady()) {
        throw new HttpError(503, "Sign-up needs email, which isn't set up on this server yet. Ask your administrator for an account.");
    }
    await enforce([LIMITS.signUpIp, ip], [LIMITS.signUpEmail, input.email]);
    if (await findByEmail(input.email)) {
        await sendDirectEmail(input.email, "You already have a DeltaPro account", "Someone, probably you, tried to sign up with this email. You already have an account. Use the link below if you need to set a password. If this wasn't you, ignore this email.", `${appBaseUrl()}/forgot-password`, { platform: true });
        return;
    }
    const claim: SignupClaim = { purpose: "signup", email: input.email, name: input.name, company: input.company || undefined, region: input.region };
    // In the fragment, so the token never reaches server logs or Referer headers.
    const link = `${appBaseUrl()}/verify-email#token=${signToken(claim, SIGNUP_TTL_SECONDS)}`;
    await sendDirectEmail(input.email, "Confirm your email for DeltaPro", "Use the link below to confirm this address and choose a password. It works for 24 hours. If you didn't ask for this, ignore this email.", link, { platform: true });
}

/** Step 2: the link proves the mailbox, so the account and its organization are created now. */
export async function completeSignup(token: string, password: string, ip: string | null) {
    await enforce([LIMITS.tokenIp, ip]);
    const claim = verifyToken<SignupClaim>(token);
    if (!claim || claim.purpose !== "signup") throw new HttpError(400, "This link is invalid or has expired. Sign up again to get a new one.");
    assertSignupAllowed(claim.email);
    if (await findByEmail(claim.email)) throw new HttpError(409, "This email already has an account. Sign in instead.");

    const { organization, role, created } = await resolveOrganizationForSignup(claim.email, claim.company, claim.region);
    try {
        const user = await runWithTenant(organization.id, () =>
            createEmployee(null, { email: claim.email, name: claim.name, password, role: isBootstrapAdmin(claim.email) ? Role.ADMIN : role }, { emailVerified: true }),
        );
        return { id: user.id, email: user.email, organization: { id: organization.id, name: organization.name, created } };
    } catch (e) {
        // Two submits at once: only one account wins. Don't leave the loser's empty organization behind.
        if (created) await discardEmptyOrganization(organization.id).catch(() => {});
        throw e;
    }
}

// ---------- Password reset ----------

/** Step 1 of password reset: email a one-hour link through the user's own organization's email integration. */
export async function requestPasswordReset(email: string, ip: string | null) {
    await enforce([LIMITS.resetIp, ip], [LIMITS.resetEmail, email]);
    const user = await findByEmail(email);
    if (!user?.isActive) return;
    const token = randomBytes(32).toString("base64url");
    await rootPrisma.verificationToken.deleteMany({ where: { identifier: `reset:${email}` } });
    await rootPrisma.verificationToken.create({ data: { identifier: `reset:${email}`, token: sha(token), expires: new Date(Date.now() + TOKEN_TTL_MS) } });
    const link = `${appBaseUrl()}/reset-password#token=${token}`;
    await runWithTenant(user.organizationId, () =>
        sendDirectEmail(email, "Reset your DeltaPro password", "Use the link below to choose a new password. It expires in one hour. If you didn't ask for this, ignore this email.", link),
    );
}

/** Step 2: set the new password. The emailed token also proves the address. Other sessions end within minutes (see auth.ts). */
export async function completePasswordReset(token: string, password: string, ip: string | null) {
    await enforce([LIMITS.tokenIp, ip]);
    return runAsSystem(async () => {
        const row = await rootPrisma.verificationToken.findUnique({ where: { token: sha(token) } });
        if (!row || !row.identifier.startsWith("reset:") || row.expires < new Date()) {
            throw new HttpError(400, "This reset link is invalid or has expired. Request a new one.");
        }
        const email = row.identifier.slice("reset:".length);
        const user = await rootPrisma.user.findUniqueOrThrow({ where: { email } });
        await rootPrisma.$transaction([
            rootPrisma.user.update({ where: { email }, data: { passwordHash: await hashPassword(password), emailVerified: user.emailVerified ?? new Date() } }),
            rootPrisma.verificationToken.delete({ where: { token: row.token } }),
            rootPrisma.session.deleteMany({ where: { user: { email } } }),
        ]);
    });
}

// ---------- Own account ----------

export async function updateOwnProfile(userId: string, input: { name: string }) {
    return rootPrisma.user.update({ where: { id: userId }, data: { name: input.name }, select: { id: true, name: true } });
}

export async function changeOwnPassword(userId: string, current: string, next: string) {
    const user = await rootPrisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.passwordHash) throw new HttpError(409, "You don't have a password yet. Use the reset link to add one.");
    await enforce([LIMITS.passwordChange, userId]);
    if (!(await verifyPassword(current, user.passwordHash))) throw new HttpError(400, "Your current password is wrong.");
    await rootPrisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next) } });
    await clear(LIMITS.passwordChange, userId);
}

// ---------- SSO ----------

/**
 * Decides whether an SSO identity may sign in: true, false (denied) or a page to send them to.
 * Runs before Auth.js links or creates anything. Accounts are matched by email, so the provider
 * must have proven it. If nobody had proven an existing account's address before, any password
 * on it was set by someone else, so it is removed.
 */
export async function authorizeSso(provider: string | undefined, rawEmail: string | null | undefined, profile: Record<string, unknown> | undefined): Promise<boolean | string> {
    const email = rawEmail?.toLowerCase();
    if (!provider || !email || !isAllowedDomain(email)) return false;
    const existing = await findByEmail(email);
    if (existing && !existing.isActive) return false;
    if (!ssoEmailIsVerified(provider, profile)) return "/login?error=EmailNotVerified";
    if (existing) {
        await rootPrisma.user.updateMany({ where: { email, emailVerified: null }, data: { emailVerified: new Date(), passwordHash: null } });
        return true;
    }
    return (await ssoSignupAllowed(email)) || "/login?error=SignupClosed";
}

/** With sign-up turned off, only an organization that opted in to domain join may gain accounts this way. */
async function ssoSignupAllowed(email: string) {
    if (signupAllowed()) return true;
    const domain = email.split("@")[1];
    return !!(await rootPrisma.organization.findFirst({ where: { domain, allowDomainJoin: true, status: "ACTIVE" }, select: { id: true } }));
}

/** Changes whenever the password does, so sessions opened with an old password can be ended. */
export const passwordFingerprint = (hash: string | null) => (hash ? sha(hash).slice(0, 16) : "none");
