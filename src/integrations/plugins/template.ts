/** Placeholders like {{data.user.name}}. Nothing is ever evaluated: each one is replaced by a value, escaped for where it stands. */
const PLACEHOLDER = /\{\{\s*([\w.]+)\s*\}\}/g;

export class TemplateError extends Error {}

export type Values = { event: Record<string, unknown>; data: unknown; settings: Record<string, unknown>; secrets: Record<string, unknown> };

export const placeholders = (text: string) => [...text.matchAll(PLACEHOLDER)].map(m => m[1]);

/** Every name and every text in a JSON value. */
export function stringsIn(value: unknown): { keys: string[]; values: string[] } {
    if (typeof value === "string") return { keys: [], values: [value] };
    if (!value || typeof value !== "object") return { keys: [], values: [] };
    const inner = Object.values(value).map(stringsIn);
    return { keys: [...(Array.isArray(value) ? [] : Object.keys(value)), ...inner.flatMap(i => i.keys)], values: inner.flatMap(i => i.values) };
}

type Plain = string | number | boolean | null;

function lookUp(path: string, values: Values): Plain {
    let at: unknown = values;
    for (const part of path.split(".")) at = at && typeof at === "object" && Object.hasOwn(at, part) ? (at as Record<string, unknown>)[part] : undefined;
    if (at === undefined || at === null) return null;
    if (typeof at === "string" || typeof at === "number" || typeof at === "boolean") return at;
    throw new TemplateError(`${path} is a list, not a single value.`);
}

/** Values are percent-encoded, so one can't add a parameter or leave its place in the path. */
export function renderUrl(template: string, values: Values): string {
    const url = template.replace(PLACEHOLDER, (_, path: string) => encodeURIComponent(String(lookUp(path, values) ?? "")));
    const before = new URL(template.replace(PLACEHOLDER, "x")), after = new URL(url);
    // "." and ".." survive encoding and would climb out of the path, which changes the number of parts.
    if (after.origin !== before.origin || after.pathname.split("/").length !== before.pathname.split("/").length || /(^|\/)(\.|%2e){1,2}(\/|$)/i.test(url.split("?")[0].slice(before.origin.length))) {
        throw new TemplateError("A value would change the address.");
    }
    return url;
}

/** A text that is only a placeholder keeps its type. Anything else becomes text. JSON.stringify does the escaping. */
export function renderJson(template: unknown, values: Values): unknown {
    if (typeof template === "string") {
        const only = /^\{\{\s*([\w.]+)\s*\}\}$/.exec(template);
        return only ? lookUp(only[1], values) : template.replace(PLACEHOLDER, (_, path: string) => String(lookUp(path, values) ?? ""));
    }
    if (Array.isArray(template)) return template.map(t => renderJson(t, values));
    if (template && typeof template === "object") return Object.fromEntries(Object.entries(template).map(([k, v]) => [k, renderJson(v, values)]));
    return template ?? null;
}

export function renderHeader(template: string, values: Values): string {
    const text = template.replace(PLACEHOLDER, (_, path: string) => String(lookUp(path, values) ?? ""));
    if (/[^\x20-\x7e]/.test(text)) throw new TemplateError("A header value has characters that aren't allowed.");
    return text;
}
