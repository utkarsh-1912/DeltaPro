"use client";

import * as React from "react";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadCsv } from "@/components/page";
import { ApiError, api } from "@/components/use-api";
import { useToast } from "@/hooks/use-toast";

const PAGE = 50;
const MAX = 500; // the most the server returns at once

const withParams = (url: string, limit: number, cursor: string | null) =>
  `${url}${url.includes("?") ? "&" : "?"}${new URLSearchParams({ limit: String(limit), ...(cursor ? { cursor } : {}) })}`;
const asError = (e: unknown) => (e instanceof ApiError ? e : new ApiError(0, String(e)));

type State<T, Rest> = { url: string | null; items: T[]; page: Rest | null; cursor: string | null; error: ApiError | null; loading: boolean; busy: boolean; moreError: string | null };

/**
 * A list that loads a page at a time. `page` holds the other fields of the latest answer, such as totals.
 * Filters belong in the URL, so they apply to every row and not only to the loaded ones. When the URL
 * changes, the old rows stay until the new ones arrive. reload() fetches as many rows as were showing.
 */
export function usePaged<T extends { id: string }, Rest = object>(url: string | null, { field = "items", limit = PAGE }: { field?: string; limit?: number } = {}) {
  const [s, set] = React.useState<State<T, Rest>>({ url: null, items: [], page: null, cursor: null, error: null, loading: false, busy: false, moreError: null });
  const run = React.useRef(0); // the latest request; answers to earlier ones are dropped
  const shown = React.useRef<{ url: string | null; count: number }>({ url: null, count: 0 });
  React.useEffect(() => { shown.current = { url: s.url, count: s.items.length }; }, [s.url, s.items]);

  const reload = React.useCallback(async () => {
    const mine = ++run.current;
    if (!url) return;
    const wanted = shown.current.url === url ? shown.current.count : 0;
    set(x => ({ ...x, loading: true, busy: false, moreError: null }));
    try {
      const items: T[] = [];
      let cursor: string | null = null;
      let page: any;
      do {
        page = await api(withParams(url, Math.min(MAX, Math.max(limit, wanted - items.length)), cursor));
        if (run.current !== mine) return;
        items.push(...page[field]);
        cursor = page.nextCursor;
      } while (cursor && items.length < wanted);
      set({ url, items, page, cursor, error: null, loading: false, busy: false, moreError: null });
    } catch (e) {
      if (run.current === mine) set({ url, items: [], page: null, cursor: null, error: asError(e), loading: false, busy: false, moreError: null });
    }
  }, [url, field, limit]);
  React.useEffect(() => { reload(); }, [reload]);

  const loadMore = async () => {
    if (!url || s.url !== url || !s.cursor || s.busy || s.loading) return;
    const mine = ++run.current;
    set(x => ({ ...x, busy: true, moreError: null }));
    try {
      const page: any = await api(withParams(url, limit, s.cursor));
      if (run.current !== mine) return;
      set(x => {
        const have = new Set(x.items.map(i => i.id));
        return { ...x, items: [...x.items, ...(page[field] as T[]).filter(i => !have.has(i.id))], page, cursor: page.nextCursor, busy: false };
      });
    } catch (e) {
      if (run.current === mine) set(x => ({ ...x, busy: false, moreError: asError(e).message }));
    }
  };

  return {
    items: s.items, page: s.page, error: s.error, loading: s.loading || (!!url && s.url !== url), reload,
    hasMore: !!s.cursor, loadMore, busy: s.busy, moreError: s.moreError,
    /** For showing a change before the server has confirmed it. */
    change: React.useCallback((fn: (items: T[]) => T[]) => set(x => ({ ...x, items: fn(x.items) })), []),
  };
}

/** The button under a paged list. Nothing once every row is showing. */
export function ShowMore({ list, label = "Show more", className = "flex flex-col items-center gap-2 border-t px-4 py-3" }: { list: { hasMore: boolean; loadMore: () => void; busy: boolean; loading: boolean; moreError: string | null }; label?: string; className?: string }) {
  if (!list.hasMore) return null;
  return (
    <div className={className}>
      {list.moreError && <p role="alert" className="text-[13px] text-destructive">{list.moreError}</p>}
      <Button variant="outline" size="sm" disabled={list.busy || list.loading} onClick={list.loadMore}>{list.busy && <Loader2 className="animate-spin" />} {label}</Button>
    </div>
  );
}

/** Downloads every row the URL matches, not only those on screen. */
export function DownloadCsv<T>({ url, field = "items", filename, row, disabled, size }: { url: string; field?: string; filename: string; row: (item: T) => Record<string, unknown>; disabled?: boolean; size?: "sm" }) {
  const { toast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const rows: T[] = [];
      let cursor: string | null = null;
      do {
        const page: any = await api(withParams(url, MAX, cursor));
        rows.push(...page[field]);
        cursor = page.nextCursor;
      } while (cursor);
      downloadCsv(filename, rows.map(row));
    } catch (e) { toast({ variant: "destructive", title: "The file wasn’t made", description: asError(e).message }); }
    finally { setBusy(false); }
  };
  return <Button variant="outline" size={size} disabled={disabled || busy} onClick={download}>{busy ? <Loader2 className="animate-spin" /> : <Download />} Download CSV</Button>;
}

/** The value once it has stopped changing for a moment, for searching while someone types. */
export function useSettled(value: string, ms = 250) {
  const [settled, setSettled] = React.useState(value);
  React.useEffect(() => { const t = setTimeout(() => setSettled(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return settled;
}
