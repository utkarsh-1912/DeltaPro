import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/activity";
import { HttpError, isPeopleAdmin, type SessionUser } from "@/lib/api";
import { newestFirst, type PageInput } from "@/lib/paging";
import { formatDay, formatMoment, localNow, type Region } from "@/lib/region";

export type AuditFilter = { actorId?: string | null; action?: string | null; entityType?: string | null; entityId?: string | null; from?: string | null; to?: string | null };

export type AuditEntry = {
    id: string;
    at: string;
    actor: { id: string; name: string } | null;
    action: string;
    /** Follows the person's name: "approved a time off request". */
    sentence: string;
    entityType: string;
    entityId: string;
    details: unknown;
};

const EXPORT_LIMIT = 10_000;
const NO_ACTOR = "DeltaPro";

// ---------- What may leave the log ----------

const SECRET_WORDS = new Set(["secret", "secrets", "token", "tokens", "password", "credential", "credentials", "authorization", "cookie", "signature", "hash", "apikey", "identifier", "identifiers",
    "iban", "bic", "swift", "bank", "ssn", "passport", "pan", "aadhaar", "uan", "nino", "taxid", "routing", "accountnumber"]);
const PAY_WORDS = new Set(["annual", "salary", "ctc", "gross", "net", "deductions", "employer", "total", "totals", "payout", "pay", "tax", "bonus"]);

const words = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** "apiKey" and "taxId" only count when the words are next to each other. */
const matches = (key: string, set: Set<string>) => {
    const w = words(key);
    return w.some((x, i) => set.has(x) || (i > 0 && set.has(w[i - 1] + x)));
};

/**
 * Services never put secrets in the log, but rows live for years and the export leaves the building,
 * so anything named like a secret, an identifier or somebody's pay is hidden here as well.
 */
export function redact(value: unknown, depth = 0): unknown {
    if (depth > 6) return "…";
    if (typeof value === "string") return /^(f1|v1|v2)\.[\w+/=-]{10,}|^Bearer /.test(value) ? "[hidden]" : value.length > 300 ? `${value.slice(0, 300)}…` : value;
    if (Array.isArray(value)) return value.slice(0, 100).map(v => redact(v, depth + 1));
    if (value && typeof value === "object") {
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k,
            v === null || typeof v === "boolean" ? v : matches(k, SECRET_WORDS) ? "[hidden]" : matches(k, PAY_WORDS) ? "[pay hidden]" : redact(v, depth + 1)]));
    }
    return value;
}

// ---------- Sentences ----------

type Ctx = { d: Record<string, any>; entityId: string; who: (id: unknown) => string; region: Region };

const text = (v: unknown, otherwise: string) => (typeof v === "string" && v ? v : otherwise);
const plain = (v: unknown) => String(v ?? "").replace(/[_-]+/g, " ").toLowerCase();
const month = (c: Ctx, v: unknown = c.d.month) => (typeof v === "string" && /^\d{4}-\d{2}$/.test(v) ? ` for ${formatDay(v, c.region, "month")}` : "");
const count = (n: unknown, one: string, many: string) => (typeof n === "number" ? `${n} ${n === 1 ? one : many}` : many);

const SENTENCES: Record<string, (c: Ctx) => string> = {
    "assistant.absence_reported": () => "reported an absence through the assistant",
    "assistant.confirmed": () => "confirmed a change that a connected assistant prepared",
    "assistant.leave_requested": () => "asked for time off through the assistant",
    "attendance.regularization_approved": () => "approved an attendance correction",
    "attendance.regularization_rejected": () => "turned down an attendance correction",
    "attendance.settings_updated": () => "changed the attendance settings",
    "audit.exported": c => `exported ${count(c.d.rows, "entry", "entries")} from the audit log`,
    "checklist.offboarding_started": c => `started offboarding for ${c.who(c.d.userId)}`,
    "checklist.onboarding_started": c => `started onboarding for ${c.who(c.d.userId)}`,
    "cover.cancelled": () => "cancelled a request for shift cover",
    "cover.filled": () => "accepted a shift as cover",
    "cover.offered": c => `asked ${count(c.d.people, "person", "people")} to cover a shift`,
    "cover.requested": () => "asked for cover for a shift",
    "document.deleted": c => (c.d.title ? `deleted the document “${c.d.title}”` : "deleted a document"),
    "document.uploaded": c => (c.d.companyWide ? "published a company document" : `added a personal document (${plain(c.d.category)})`),
    "expense.approved": () => "approved an expense claim",
    "expense.reimbursed": () => "marked an expense claim as paid back",
    "expense.rejected": () => "turned down an expense claim",
    "holidays.deleted": c => `deleted the holiday ${text(c.d.name, "")}`.trim(),
    "holidays.updated": c => `added ${count(c.d.count, "holiday", "holidays")}`,
    "integration.connected": c => `connected ${plain(text(c.d.provider, "an integration"))}`,
    "integration.created": c => `added an integration${c.d.provider ? ` with ${plain(c.d.provider)}` : ""}`,
    "integration.deleted": c => `removed the integration ${text(c.d.name, plain(c.d.provider))}`,
    "integration.updated": c => (c.d.enabled === false ? "turned off an integration" : "changed an integration"),
    "invoice.approved": c => `approved invoice ${text(c.d.number, "")}`.trim(),
    "invoice.paid": c => `marked invoice ${text(c.d.number, "")} as paid`.replace("  ", " "),
    "invoice.rejected": c => `sent back invoice ${text(c.d.number, "")}`.trim(),
    "invoice.submitted": c => `submitted invoice ${text(c.d.number, "")}`.trim(),
    "leave.approved": () => "approved a time off request",
    "leave.cancelled": () => "cancelled a time off request",
    "leave.rejected": () => "turned down a time off request",
    "leave.requested": () => "asked for time off",
    "leave_policy.created": c => `added the leave policy ${text(c.d.name, "")}`.trim(),
    "leave_policy.deleted": c => `deleted the leave policy ${text(c.d.name, "")}`.trim(),
    "leave_policy.updated": c => `changed the leave policy ${text(c.d.to?.name, text(c.d.code, ""))}`.trim(),
    "location.created": c => `added the location ${text(c.d.name, "")}`.trim(),
    "location.deleted": () => "deleted a location",
    "location.updated": c => `changed the location ${text(c.d.name, "")}`.trim(),
    "oauth.client_allowed": () => "allowed an app to be connected",
    "oauth.client_blocked": () => "blocked an app",
    "oauth.client_requested": c => `asked an admin to allow ${text(c.d.clientName, "an app")}`,
    "oauth.granted": c => `connected ${text(c.d.clientName, "an app")} to their account`,
    "oauth.reuse_detected": () => "had an app disconnected because an old access key was used again",
    "oauth.revoked": c => (c.d.by === "app" ? "had an app disconnect itself" : "disconnected an app"),
    "organization.plan_changed": c => `changed the plan${c.d.plan ? ` to ${plain(c.d.plan)}` : ""}`,
    "organization.updated": () => "changed the organization settings",
    "payroll.attendance_exported": c => `exported attendance for payroll${month(c, c.entityId)}`,
    "payroll.draft_deleted": c => `deleted a payroll draft${month(c)}`,
    "payroll.exported": c => `exported a payroll file for ${count(c.d.people, "person", "people")}`,
    "payroll.finalized": c => `finalized payroll${month(c)}`,
    "payroll.paid": c => `marked payroll as paid${month(c)}`,
    "payroll.processed": c => `calculated payroll${month(c)}`,
    "payroll.salary_updated": c => `changed the pay details of ${c.who(c.d.userId)}`,
    "plugin.updated": c => `updated the plugin ${plain(c.d.key)}${c.d.needsReview ? ", which now needs an admin’s review" : ""}`,
    "privacy.erased": c => `erased the personal data of ${c.who(c.entityId)}`,
    "privacy.exported": c => `downloaded the personal data held about ${c.who(c.entityId)}`,
    "project.updated": c => `edited the project ${text(c.d.name, "")}`.trim(),
    "review_cycle.closed": () => "closed a review cycle",
    "review_cycle.launched": c => `launched a review cycle with ${count(c.d.reviews, "review", "reviews")}`,
    "rota.deleted": () => "deleted a rota",
    "rota.drafted": c => `saved a draft rota${c.d.startDate ? ` starting ${formatDay(c.d.startDate, c.region)}` : ""}`,
    "rota.edited": c => `edited a rota for ${count(c.d.members?.length, "person", "people")}`,
    "rota.published": c => `published a rota${c.d.startDate ? ` starting ${formatDay(c.d.startDate, c.region)}` : ""}`,
    "rota.swapped": () => "swapped two people’s shifts",
    "rota.weekend_swapped": () => "swapped two people’s weekends",
    "swap.accept": () => "accepted a shift swap",
    "swap.approve": () => "approved a shift swap",
    "swap.cancel": () => "cancelled a shift swap",
    "swap.decline": () => "declined a shift swap",
    "swap.reject": () => "turned down a shift swap",
    "team.created": c => `created the team ${text(c.d.name, "")}`.trim(),
    "team.deleted": () => "deleted a team",
    "team.updated": () => "changed a team",
    "user.created": c => `added ${c.who(c.entityId)}${c.d.role ? ` as ${roleName(c.d.role)}` : ""}`,
    "user.password_set": c => `set a new password for ${c.who(c.entityId)}`,
    "user.role_changed": c => `changed the role of ${c.who(c.entityId)} from ${roleName(c.d.from)} to ${roleName(c.d.to)}`,
    "user.worker_type_changed": c => `changed how ${c.who(c.entityId)} is employed${c.d.to ? ` to ${plain(c.d.to)}` : ""}`,
};

const roleName = (r: unknown) => ({ ADMIN: "admin", HR: "HR", PM: "manager", USER: "employee" })[String(r)] ?? plain(r);

/** "integration.deleted" becomes "Integration: deleted", for the filter list and for actions without a sentence yet. */
export function actionLabel(action: string) {
    const [area, ...rest] = action.split(".");
    const head = area === "privacy" ? "Personal data" : area === "user" ? "Person" : area === "leave" ? "Time off" : area === "oauth" ? "Connected app" : plain(area).replace(/^./, x => x.toUpperCase());
    return rest.length ? `${head}: ${plain(rest.join(" "))}` : head;
}

export function describeAudit(row: { action: string; entityId: string; data: unknown }, names: Map<string, string>, region: Region): string {
    const d = row.data && typeof row.data === "object" && !Array.isArray(row.data) ? (row.data as Record<string, any>) : {};
    const make = SENTENCES[row.action];
    return make ? make({ d, entityId: row.entityId, region, who: id => names.get(String(id)) ?? "someone" }) : `made a change (${actionLabel(row.action)})`;
}

// ---------- Reading ----------

function assertReader(actor: SessionUser) {
    if (!isPeopleAdmin(actor)) throw new HttpError(403, "Only HR and admins can read the audit log.");
}

/** The instant a calendar day starts in a timezone. Two passes settle days when the clocks change. */
export function startOfDayIn(day: string, timezone: string): Date {
    const want = Date.parse(`${day}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(want)) throw new HttpError(400, "Enter dates as year-month-day.");
    let at = want;
    for (let i = 0; i < 2; i++) {
        const seen = localNow(timezone, new Date(at));
        at += want - (Date.parse(`${seen.day}T00:00:00Z`) + seen.minute * 60000);
    }
    return new Date(at);
}

function whereFor(f: AuditFilter, region: Region): Prisma.AuditLogWhereInput {
    if (f.from && f.to && f.from > f.to) throw new HttpError(400, "The first day must be before the last day.");
    const createdAt: Prisma.DateTimeFilter = {};
    if (f.from) createdAt.gte = startOfDayIn(f.from, region.timezone);
    if (f.to) {
        startOfDayIn(f.to, region.timezone); // rejects a malformed day before it is moved on by one
        createdAt.lt = startOfDayIn(new Date(Date.parse(`${f.to}T00:00:00Z`) + 86400000).toISOString().slice(0, 10), region.timezone);
    }
    return {
        ...(f.actorId ? { actorId: f.actorId === "none" ? null : f.actorId } : {}),
        ...(f.action ? { action: f.action } : {}),
        ...(f.entityType ? { entityType: f.entityType } : {}),
        ...(f.entityId ? { entityId: f.entityId } : {}),
        ...(f.from || f.to ? { createdAt } : {}),
    };
}

const readRows = (where: Prisma.AuditLogWhereInput, input: PageInput) =>
    newestFirst.page(input, q => prisma.auditLog.findMany({ where: { AND: [where, q.after] }, include: { actor: { select: { id: true, name: true, email: true } } }, orderBy: q.orderBy, take: q.take }));
type Row = Awaited<ReturnType<typeof readRows>>["items"][number];

/** Names of the people the rows are about, in one query. */
async function namesFor(rows: Row[]) {
    const ids = new Set<string>();
    for (const r of rows) {
        if (r.entityType === "User") ids.add(r.entityId);
        const about = (r.data as { userId?: unknown } | null)?.userId;
        if (typeof about === "string") ids.add(about);
    }
    const people = ids.size ? await prisma.user.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true, email: true } }) : [];
    return new Map(people.map(p => [p.id, p.name ?? p.email ?? "someone"]));
}

const toEntry = (r: Row, names: Map<string, string>, region: Region): AuditEntry => ({
    id: r.id, at: r.createdAt.toISOString(),
    actor: r.actor ? { id: r.actor.id, name: r.actor.name ?? r.actor.email ?? "Unnamed person" } : null,
    action: r.action, sentence: describeAudit(r, names, region), entityType: r.entityType, entityId: r.entityId,
    details: r.data === null ? null : redact(r.data),
});

export async function listAuditLog(actor: SessionUser, region: Region, filter: AuditFilter, cursor?: string | null): Promise<{ items: AuditEntry[]; nextCursor: string | null }> {
    assertReader(actor);
    const { items, nextCursor } = await readRows(whereFor(filter, region), { cursor });
    const names = await namesFor(items);
    return { items: items.map(r => toEntry(r, names, region)), nextCursor };
}

/** The actions and people that appear in this organization's log, for the filters. */
export async function auditOptions(actor: SessionUser) {
    assertReader(actor);
    const [actions, actors] = await Promise.all([
        prisma.auditLog.groupBy({ by: ["action"], orderBy: { action: "asc" } }),
        prisma.auditLog.groupBy({ by: ["actorId"] }),
    ]);
    const ids = actors.map(a => a.actorId).filter((x): x is string => !!x);
    const people = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } });
    return {
        actions: actions.map(a => ({ value: a.action, label: actionLabel(a.action) })).sort((a, b) => a.label.localeCompare(b.label)),
        people: people.map(p => ({ id: p.id, name: p.name ?? p.email ?? "Unnamed person" })),
        automatic: actors.some(a => a.actorId === null),
    };
}

// ---------- Export ----------

/** Quoted, and kept as text by spreadsheets that would run a cell starting with =, +, - or @ as a formula. */
export function csvCell(value: unknown): string {
    const s = value == null ? "" : String(value);
    return `"${(/^\s*[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
}

/** Everything that matches the filter, newest first, up to 10,000 rows. The export is itself recorded. */
export async function exportAuditCsv(actor: SessionUser, region: Region, filter: AuditFilter) {
    assertReader(actor);
    const where = whereFor(filter, region);
    const lines = [["Time", "Time (UTC)", "Person", "Email", "What happened", "Action", "Record type", "Record ID", "Details"].map(csvCell).join(",")];
    let cursor: string | null = null;
    let left = EXPORT_LIMIT;
    do {
        const { items: rows, nextCursor }: Awaited<ReturnType<typeof readRows>> = await readRows(where, { cursor, limit: Math.min(1000, left) });
        const names = await namesFor(rows);
        for (const r of rows) {
            const e = toEntry(r, names, region);
            lines.push([formatMoment(r.createdAt, region), e.at, e.actor?.name ?? NO_ACTOR, r.actor?.email ?? "", `${e.actor?.name ?? NO_ACTOR} ${e.sentence}`, e.action, e.entityType, e.entityId, e.details === null ? "" : JSON.stringify(e.details)].map(csvCell).join(","));
        }
        cursor = nextCursor;
        left -= rows.length;
    } while (cursor && left > 0);
    await audit(prisma, actor.id, "audit.exported", "AuditLog", "export", { rows: lines.length - 1, from: filter.from ?? null, to: filter.to ?? null });
    // The mark at the start tells Excel the file is UTF-8, so names keep their accents.
    return `\uFEFF${lines.join("\r\n")}\r\n`;
}
