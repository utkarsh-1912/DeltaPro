"use client";

import { signIn } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { useApi } from "@/components/use-api";

const LABELS: Record<string, string> = {
  google: "Continue with Google",
  "microsoft-entra-id": "Continue with Microsoft",
};

/** Renders a button per SSO provider the server has configured; nothing when none are. */
export function SsoButtons({ disabled }: { disabled?: boolean }) {
  const { data } = useApi<Record<string, { id: string; name: string; type: string }>>("/api/auth/providers");
  const providers = Object.values(data ?? {}).filter(p => p.type !== "credentials");
  if (providers.length === 0) return null;
  const start = (id: string) => signIn(id, { callbackUrl: new URLSearchParams(window.location.search).get("from") || "/dashboard" });
  return (
    <div className="mt-6 space-y-3">
      <div className="flex items-center gap-3 text-[12px] text-muted-foreground"><span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" /></div>
      {providers.map(p => <Button key={p.id} type="button" variant="outline" className="w-full" disabled={disabled} onClick={() => start(p.id)}>{LABELS[p.id] ?? `Continue with ${p.name}`}</Button>)}
    </div>
  );
}
