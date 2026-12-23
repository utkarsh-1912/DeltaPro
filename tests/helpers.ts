/**
 * Database tests need TEST_DATABASE_URL pointing at a disposable local database (see
 * docs/architecture.md). They create and delete rows, so any other host is refused.
 */
import { after } from "node:test";
import { randomBytes } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
if (url && !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)) throw new Error("TEST_DATABASE_URL must point to localhost.");
process.env.DATABASE_URL = url ?? "postgres://unused";
process.env.AUTH_SECRET = "auth-secret-for-tests-only-0123456789";
process.env.INTEGRATIONS_ENCRYPTION_KEY = "integration-key-for-tests-0123456789ab";
process.env.AUTH_URL = "http://localhost:9002";
for (const k of ["RESEND_API_KEY", "EMAIL_FROM", "AUTH_ALLOWED_DOMAINS", "AUTH_ALLOW_SIGNUP", "AUTH_MICROSOFT_ENTRA_ID_ISSUER", "PLATFORM_ADMIN_EMAILS", "ALERT_WEBHOOK_URL"]) delete process.env[k];

export const dbTest = { skip: url ? false : "set TEST_DATABASE_URL to a local database" } as const;
export const run = randomBytes(4).toString("hex");
export const status = (n: number) => (e: any) => e.status === n || (console.error("expected", n, "got", e), false);

/** A fresh organization with an admin and any other people asked for. */
export async function makeOrg(label: string, people: Record<string, { role?: "ADMIN" | "HR" | "PM" | "USER"; manager?: string }> = {}) {
    const { createOrganization } = await import("@/services/organizations");
    const { createEmployee } = await import("@/services/users");
    const { runWithTenant } = await import("@/server/context");
    const org = await createOrganization(`${label} ${run}`, { plan: "ENTERPRISE" });
    const users: Record<string, any> = {};
    const inOrg = <T>(fn: () => Promise<T>) => runWithTenant(org.id, fn);
    for (const [name, p] of Object.entries({ admin: { role: "ADMIN" as const }, ...people } as typeof people)) {
        users[name] = await inOrg(() => createEmployee(null, { email: `${name}@${label}-${run}.example`, name, role: p.role ?? "USER", managerId: p.manager ? users[p.manager].id : null }, { emailVerified: true }));
    }
    return { org, users, inOrg };
}

// An open connection would keep the test process running after its last test.
if (url) after(async () => { await (await import("@/lib/prisma")).rootPrisma.$disconnect(); });
