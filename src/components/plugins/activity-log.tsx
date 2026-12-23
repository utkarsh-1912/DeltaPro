"use client";

import * as React from "react";
import { History, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Callout, EmptyState, Panel, Segmented, Skeleton, StatusPill, Toolbar } from "@/components/page";
import { useRegion } from "@/components/region";
import { api, useApi } from "@/components/use-api";
import { Busy, eventLabel } from "./shared";
import type { Delivery } from "./types";

const STATUS: Record<string, { tone: string; label: string }> = {
  PENDING: { tone: "PENDING", label: "Waiting" }, RUNNING: { tone: "IN_PROGRESS", label: "Sending" }, DONE: { tone: "DONE", label: "Sent" },
  FAILED: { tone: "PENDING", label: "Will try again" }, DEAD: { tone: "FAILED", label: "Failed" },
};

/** What was sent for one connection, newest first. */
export function ActivityLog({ connectionId, canRetry }: { connectionId: string; canRetry: boolean }) {
  const { toast } = useToast();
  const { moment } = useRegion();
  const [filter, setFilter] = React.useState<"all" | "failed">("all");
  const [busy, setBusy] = React.useState<string | null>(null);
  const { data, error, loading, reload } = useApi<Delivery[]>(`/api/integrations/${connectionId}/deliveries${filter === "failed" ? "?status=FAILED,DEAD" : ""}`);
  const retry = async (id: string) => {
    setBusy(id);
    try {
      await api(`/api/deliveries/${id}/retry`, { method: "POST" });
      toast({ title: "Tried again", description: "The log shows how it went." });
    } catch (e: any) {
      toast({ variant: "destructive", title: "Couldn't try again", description: e.message });
    }
    setBusy(null);
    await reload();
  };
  return (
    <Panel title="Activity" description="The last 100 messages.">
      <Toolbar actions={<Button variant="ghost" size="icon" aria-label="Refresh activity" onClick={reload} disabled={loading}>{loading ? <Busy /> : <RotateCw className="h-4 w-4" />}</Button>}>
        <Segmented value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "failed", label: "Failed" }]} />
      </Toolbar>
      {error ? <div className="p-4"><Callout tone="danger" title="Couldn't load the activity">{error.message}</Callout></div>
        : !data ? <div className="space-y-2 p-4"><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /></div>
        : !data.length ? <EmptyState icon={History} title={filter === "failed" ? "Nothing failed" : "Nothing yet"} description={filter === "failed" ? undefined : "Messages show up here as events happen."} />
        : (
          <ul className="divide-y">
            {data.map(d => {
              const skipped = d.status === "DONE" && d.lastError?.startsWith("Skipped: ");
              const s = skipped ? { tone: "CANCELLED", label: "Not sent" } : STATUS[d.status] ?? { tone: d.status, label: d.status };
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[13px]">
                  <div className="min-w-0 flex-1">
                    <p>{eventLabel(d.event.type)}</p>
                    <p className="text-[12px] text-muted-foreground">{moment(d.createdAt)}{d.attempts > 1 && `, ${d.attempts} tries`}</p>
                    {skipped && <p className="mt-0.5 break-words text-[12px] text-muted-foreground">{d.lastError!.slice(9)}</p>}
                    {d.lastError && d.status !== "DONE" && <p className="mt-0.5 break-words text-[12px] text-destructive">{d.lastError}</p>}
                  </div>
                  <StatusPill status={s.tone} label={s.label} />
                  {canRetry && (d.status === "FAILED" || d.status === "DEAD") && <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => retry(d.id)}>{busy === d.id && <Busy />}Try again</Button>}
                </li>
              );
            })}
          </ul>
        )}
    </Panel>
  );
}
