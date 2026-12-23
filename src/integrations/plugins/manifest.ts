import { createHash } from "node:crypto";
import { z } from "zod";
import type { EventType } from "../events";
import { checkUrl } from "../safe-fetch";
import { placeholders, stringsIn } from "./template";

/** What a plugin can be given. Each one is shown to the admin with the plugin's own reason for it. */
export const PERMISSIONS = {
    "leave:read": "See time off",
    "leave:decide": "Approve and decline time off",
    "attendance:read": "See attendance",
    "attendance:write": "Record attendance",
    "rotas:read": "See rotas and shifts",
    "tasks:read": "See tasks",
    "tasks:write": "Change tasks",
    "people:read": "See people",
    "people:write": "Add, change and deactivate people",
} as const;
export type Permission = keyof typeof PERMISSIONS;

export const CATEGORIES = ["Messaging", "Calendar", "People and HR", "Work tracking", "Attendance devices", "Sign-in and accounts", "Build your own"] as const;

const LEAVE = ["request.id", "request.type", "request.typeName", "request.startDate", "request.endDate", "request.duration", "request.isHalfDay", "request.isPaid", "request.status", "request.reason"];
const USER = ["user.id", "user.name", "user.email"];
const APPROVER = ["approver.name", "approver.email"];
const SESSION = ["log.loginTime", "log.logoutTime", "log.isWfh", "log.location"];
const CORRECTION = ["request.id", "request.type", "request.date", "request.reason", "request.status"];
const ROTA = ["generation.id", "generation.startDate", "generation.endDate", "team.name"];
const TASK = ["task.id", "task.key", "task.title", "task.description", "task.status", "task.priority", "task.type", "task.projectKey", "task.projectName", "task.url", "assignee.name", "assignee.email", "reporter.name", "reporter.email"];
const PERSON = [...USER, "user.role", "user.employeeId", "user.department", "user.designation", "manager.name", "manager.email"];

/** Everything an event can hand to a plugin, by the path used in templates. */
export const EVENT_FIELDS: Partial<Record<EventType, string[]>> = {
    "leave.requested": [...LEAVE, ...USER],
    "leave.approved": [...LEAVE, ...USER, ...APPROVER],
    "leave.rejected": [...LEAVE, ...USER, ...APPROVER],
    "leave.cancelled": [...LEAVE, ...USER],
    "attendance.clocked_in": [...SESSION, ...USER],
    "attendance.clocked_out": [...SESSION, ...USER],
    "attendance.auto_logged_out": [...SESSION, "log.reason", ...USER],
    "attendance.regularization_requested": [...CORRECTION, ...USER],
    "attendance.regularization_decided": [...CORRECTION, ...USER, ...APPROVER],
    "rota.published": ROTA,
    "rota.updated": ROTA,
    "rota.deleted": ROTA,
    "task.created": TASK,
    "task.updated": TASK,
    "task.status_changed": [...TASK, "previousStatus"],
    "task.commented": [...TASK, "comment.body", "comment.author.name"],
    "user.created": PERSON,
    "user.updated": PERSON,
    "user.deactivated": PERSON,
};

/** Sent only by the built-in connectors, as lists. Templates can't use them. */
export const LIST_FIELDS = ["assignments", "managers"];

const READS: Record<string, Permission> = { leave: "leave:read", attendance: "attendance:read", rota: "rotas:read", task: "tasks:read", user: "people:read" };
const permissionFor = (event: string) => READS[event.split(".")[0]];

const line = (max: number) => z.string().trim().min(1).max(max).refine(s => !/[\u0000-\u001f\u007f]/.test(s), "must be one line of plain text");
const host = z.string().max(253).regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/, "must be a full host name in lower case, without https:// or *").refine(h => { try { return checkUrl(`https://${h}/`).hostname === h; } catch { return false; } }, "must be a public address");

const setting = z.object({
    key: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,40}$/),
    label: line(80),
    type: z.enum(["text", "secret", "url", "select", "boolean", "textarea", "number"]),
    /** Credentials are encrypted and never shown again. */
    scope: z.enum(["config", "credentials"]),
    required: z.boolean().optional(),
    help: z.string().max(400).optional(),
    placeholder: z.string().max(200).optional(),
    options: z.array(z.object({ value: z.string().max(100), label: z.string().max(100) }).strict()).max(30).optional(),
    default: z.union([z.string().max(200), z.boolean(), z.number()]).optional(),
}).strict().refine(s => s.type !== "secret" || s.scope === "credentials", "a secret must have the credentials scope");

const action = z.object({
    event: z.string(),
    method: z.enum(["POST", "PUT", "PATCH"]),
    url: z.string().max(1000),
    headers: z.record(z.string().max(1000)).default({}),
    /** Any JSON. Text in it can hold placeholders. */
    body: z.unknown(),
}).strict();

const manifestSchema = z.object({
    schemaVersion: z.literal(1),
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,40}$/, "use lower-case letters, digits and dashes"),
    version: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/, "use a version like 1.0.0"),
    name: line(60),
    summary: line(160),
    description: z.string().trim().min(1).max(2000),
    publisher: line(80),
    category: z.enum(CATEGORIES),
    permissions: z.array(z.object({ permission: z.enum(Object.keys(PERMISSIONS) as [Permission, ...Permission[]]), reason: line(300) }).strict()).max(12),
    hosts: z.array(host).max(20),
    settings: z.array(setting).max(20),
    events: z.array(z.object({ type: z.string(), fields: z.array(z.string()).min(1).max(40) }).strict()).max(30),
    actions: z.array(action).max(30).default([]),
    /** In plain words: what leaves DeltaPro, and what comes in. */
    dataSent: z.array(line(300)).min(1).max(10),
    /** Built-in plugins only: the connector that does the work. */
    connector: z.string().optional(),
    /** Built-in plugins only: the address comes from the admin's settings. */
    hostNote: line(200).optional(),
}).strict();
export type PluginManifest = z.infer<typeof manifestSchema>;

/** Set by the connection itself, or able to change where or as whom the request goes. */
const RESERVED_HEADERS = /^(host|cookie|content-length|content-type|connection|keep-alive|transfer-encoding|te|trailer|upgrade|expect|forwarded|via|x-forwarded-.*|proxy-.*|sec-.*)$/i;

/**
 * Checks shared by every manifest, and the stricter ones for a manifest an admin pasted: it may only
 * turn events into requests, to hosts it names, with fields it lists. No code in it ever runs.
 */
export function parseManifest(input: unknown, source: "built-in" | "private"): PluginManifest {
    const issue = (path: (string | number)[], message: string): never => { throw new z.ZodError([{ code: "custom", path, message }]); };
    const m = manifestSchema.parse(input);
    const granted = new Set<string>(m.permissions.map(p => p.permission));
    const unique = (list: string[], where: string) => { if (new Set(list).size !== list.length) issue([where], "has the same entry twice"); };
    unique(m.permissions.map(p => p.permission), "permissions");
    unique(m.hosts, "hosts");
    unique(m.settings.map(s => s.key), "settings");
    unique(m.events.map(e => e.type), "events");

    m.events.forEach((e, i) => {
        const known = EVENT_FIELDS[e.type as EventType];
        if (!known) return issue(["events", i, "type"], `"${e.type}" is not an event`);
        if (!granted.has(permissionFor(e.type))) issue(["events", i], `needs the permission ${permissionFor(e.type)}`);
        const bad = e.fields.find(f => !known.includes(f) && !(source === "built-in" && LIST_FIELDS.includes(f)));
        if (bad) issue(["events", i, "fields"], `"${bad}" is not part of ${e.type}`);
    });
    if (source === "built-in") return m;

    if (m.connector || m.hostNote) issue([m.connector ? "connector" : "hostNote"], "is only for built-in plugins");
    const extra = m.permissions.find(p => !p.permission.endsWith(":read"));
    if (extra) issue(["permissions"], `${extra.permission} is only for built-in plugins`);
    const unused = m.permissions.find(p => !m.events.some(e => permissionFor(e.type) === p.permission));
    if (unused) issue(["permissions"], `${unused.permission} is not used by any event`);
    if (!m.actions.length) issue(["actions"], "needs at least one action");
    unique(m.actions.map(a => a.event), "actions");
    const idle = m.events.find(e => !m.actions.some(a => a.event === e.type));
    if (idle) issue(["events"], `${idle.type} has no action`);

    const settings = new Map(m.settings.map(s => [s.key, s.scope]));
    m.actions.forEach((a, i) => {
        const event = m.events.find(e => e.type === a.event);
        if (!event) return issue(["actions", i, "event"], `"${a.event}" is not in events`);
        // The host is written out, so what is checked here is what is called later.
        const written = /^https:\/\/([^/?#{}\\@:\s]+)(?=[/?]|$)/.exec(a.url)?.[1];
        if (!written || !m.hosts.includes(written)) issue(["actions", i, "url"], "must start with https:// and one of the hosts above, written out in full");
        if (a.url.includes("#")) issue(["actions", i, "url"], "can't contain #");
        const check = (text: string, where: "url" | "body" | "headers") => {
            for (const p of placeholders(text)) {
                const fail = (message: string) => issue(["actions", i, where], `{{${p}}} ${message}`);
                const [root, ...rest] = p.split(".");
                const name = rest.join(".");
                if (root === "event" && (name === "id" || name === "type" || name === "occurredAt")) continue;
                if (root === "data") {
                    if (where === "headers") fail("can't be used in a header");
                    if (!event.fields.includes(name)) fail("is not one of this event's fields");
                } else if (root === "settings") {
                    if (settings.get(name) !== "config") fail("is not a setting");
                } else if (root === "secrets") {
                    if (where !== "headers") fail("can only be used in a header");
                    if (settings.get(name) !== "credentials") fail("is not a secret setting");
                } else fail("is not a known value");
            }
            if (/\{\{|\}\}/.test(text.replace(/\{\{\s*[\w.]+\s*\}\}/g, ""))) issue(["actions", i, where], "has a placeholder that isn't closed or has unusual characters");
        };
        check(a.url, "url");
        for (const [k, v] of Object.entries(a.headers)) {
            if (!/^[A-Za-z0-9-]{1,60}$/.test(k) || RESERVED_HEADERS.test(k)) issue(["actions", i, "headers"], `"${k.slice(0, 40)}" can't be set`);
            if (/[^\x20-\x7e]/.test(v)) issue(["actions", i, "headers"], `"${k}" must be plain text`);
            check(v, "headers");
        }
        if (JSON.stringify(a.body ?? null).length > 10_000) issue(["actions", i, "body"], "is too large");
        const { keys, values } = stringsIn(a.body);
        values.forEach(v => check(v, "body"));
        if (keys.some(k => k.includes("{{"))) issue(["actions", i, "body"], "can only have placeholders in values, not in names");
    });
    return m;
}

/** The same manifest always gives the same digest, whatever order its keys are in. */
export function digestOf(manifest: PluginManifest): string {
    const sorted = (v: unknown): unknown => Array.isArray(v) ? v.map(sorted)
        : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, x]) => [k, sorted(x)]))
            : v;
    return createHash("sha256").update(JSON.stringify(sorted(manifest))).digest("hex");
}

/** Everything an admin agrees to, one line each. An update that adds a line has to be agreed to again. */
export const asksFor = (m: PluginManifest): string[] => [
    ...m.permissions.map(p => `permission:${p.permission}`),
    ...m.hosts.map(h => `host:${h}`),
    ...(m.hostNote ? [`host-note:${m.hostNote}`] : []),
    ...m.events.flatMap(e => e.fields.map(f => `field:${e.type}:${f}`)),
];
export const newAsks = (m: PluginManifest, agreed: string[]) => asksFor(m).filter(a => !agreed.includes(a));
