import { HttpError } from "@/lib/errors";

export const PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 500;

/** Which page to read. The cursor is the `nextCursor` of the page before; leave it out for the first. */
export type PageInput = { cursor?: string | null; limit?: number };

/** ?cursor &limit of a list request. */
export function pageInput(url: string): PageInput {
    const p = new URL(url).searchParams;
    const limit = p.get("limit") === null ? PAGE_SIZE : Number(p.get("limit"));
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) throw new HttpError(400, `A page holds 1 to ${MAX_PAGE_SIZE} rows.`);
    return { cursor: p.get("cursor"), limit };
}

type Direction = "asc" | "desc";
/** `nullable` is for ascending text columns, where PostgreSQL puts empty values last. */
type SortKey<F extends string> = { field: F; dir: Direction; kind: "date" | "text" | "nullable" };
type Value = Date | string | null;

const badCursor = () => new HttpError(400, "That page link is not valid. Reload the page.");

function decode(cursor: string, kinds: SortKey<string>["kind"][]): Value[] {
    let raw: unknown;
    try {
        raw = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    } catch {
        throw badCursor();
    }
    if (!Array.isArray(raw) || raw.length !== kinds.length) throw badCursor();
    return raw.map((v: unknown, i) => {
        if (v === null && kinds[i] === "nullable") return null;
        // PostgreSQL refuses a NUL character, which would surface as a server error.
        if (typeof v !== "string" || v.includes("\0")) throw badCursor();
        if (kinds[i] !== "date") return v;
        const d = new Date(v);
        if (!/^[1-9]\d{3}-/.test(v) || Number.isNaN(d.getTime())) throw badCursor();
        return d;
    });
}

/**
 * Pages through rows in a fixed order: the given columns, then the id. The next page starts after the
 * last row's values instead of at a row number, so rows added meanwhile, or sharing a timestamp, are
 * neither skipped nor repeated.
 *
 *   newest.page(input, q => prisma.asset.findMany({ where: { AND: [where, q.after] }, orderBy: q.orderBy, take: q.take }))
 */
export function sortedBy<F extends string>(...columns: SortKey<F>[]) {
    const keys: SortKey<F | "id">[] = [...columns, { field: "id", dir: columns[columns.length - 1].dir, kind: "text" }];
    const orderBy = keys.map(k => ({ [k.field]: k.dir }) as { [K in F | "id"]?: Direction });

    const after = (cursor: string): { OR: any[] } => {
        const at = decode(cursor, keys.map(k => k.kind));
        const beyond = (k: SortKey<string>, v: Value) =>
            v === null ? [] : k.dir === "desc" ? [{ [k.field]: { lt: v } }] : [{ [k.field]: { gt: v } }, ...(k.kind === "nullable" ? [{ [k.field]: null }] : [])];
        return { OR: keys.flatMap((k, i) => beyond(k, at[i]).map(b => ({ AND: [...keys.slice(0, i).map((e, j) => ({ [e.field]: at[j] })), b] }))) };
    };

    return {
        async page<T extends { id: string } & { [K in F]: Value }>(
            input: PageInput,
            read: (q: { after: { OR?: any[] }; orderBy: typeof orderBy; take: number }) => Promise<T[]>,
        ): Promise<{ items: T[]; nextCursor: string | null }> {
            const limit = input.limit ?? PAGE_SIZE;
            const rows = await read({ after: input.cursor ? after(input.cursor) : {}, orderBy, take: limit + 1 });
            const items = rows.slice(0, limit), last = items[limit - 1];
            return { items, nextCursor: rows.length > limit ? Buffer.from(JSON.stringify(keys.map(k => last[k.field]))).toString("base64url") : null };
        },
    };
}

export const newestFirst = sortedBy({ field: "createdAt", dir: "desc", kind: "date" });

/** "Contains these words" for a database column. %, _ and \ are ordinary characters here, not wildcards. */
export const containsText = (q: string) => ({ contains: q.replace(/\0/g, "").replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const });
