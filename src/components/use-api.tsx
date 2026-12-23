"use client";

import * as React from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/page";

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: any) {
    super(message);
  }
}

/** fetch() for the DeltaPro API: JSON in and out, throws ApiError with the server's message. */
export async function api<T = any>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch(url, {
    ...rest,
    headers: json !== undefined ? { "Content-Type": "application/json", ...(rest.headers ?? {}) } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || `Request failed (${res.status})`, data.details);
  return data as T;
}

/** Loads a URL and exposes { data, error, loading, reload }. Pass null to skip. */
export function useApi<T = any>(url: string | null) {
  const [state, setState] = React.useState<{ data: T | null; error: ApiError | null; loading: boolean }>({ data: null, error: null, loading: !!url });
  const load = React.useCallback(async () => {
    if (!url) return;
    setState(s => ({ ...s, loading: true }));
    try {
      setState({ data: await api<T>(url), error: null, loading: false });
    } catch (e) {
      setState({ data: null, error: e instanceof ApiError ? e : new ApiError(0, String(e)), loading: false });
    }
  }, [url]);
  React.useEffect(() => {
    load();
  }, [load]);
  return { ...state, reload: load };
}

/** Shown when the API answers 402: the feature is not in the organization's plan. */
export function UpgradeNotice({ error, isAdmin }: { error: ApiError; isAdmin?: boolean }) {
  return (
    <div className="surface">
      <EmptyState
        icon={Lock}
        title="Not in your current plan"
        description={isAdmin ? error.message : `${error.message} Ask an admin to change the plan.`}
        action={isAdmin ? <Button asChild><Link href="/organization">Compare plans</Link></Button> : undefined}
      />
    </div>
  );
}
