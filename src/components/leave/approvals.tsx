"use client";

import * as React from "react";
import { Check, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Panel, PersonAvatar } from "@/components/page";
import { messageOf } from "@/components/people-settings/parts";
import { useRegion } from "@/components/region";
import { ShowMore, type usePaged } from "@/components/paged";
import { api } from "@/components/use-api";
import { useToast } from "@/hooks/use-toast";
import { daysText, type Approval } from "./types";

export function Approvals({ list, onChanged }: { list: ReturnType<typeof usePaged<Approval>>; onChanged: () => void }) {
  const requests = list.items;
  const { toast } = useToast();
  const { number, range } = useRegion();
  const [busy, setBusy] = React.useState<string | null>(null);
  const decide = async (r: Approval, status: "APPROVED" | "REJECTED") => {
    setBusy(r.id);
    try {
      await api(`/api/leave/requests/${r.id}`, { method: "PATCH", json: { status } });
      toast({ title: status === "APPROVED" ? "Request approved" : "Request declined", description: `${r.user.name ?? "They"} will be told.` });
    } catch (e) {
      toast({ variant: "destructive", title: "Not decided", description: messageOf(e) });
    } finally {
      setBusy(null);
      onChanged();
    }
  };
  if (!requests.length) return <Panel><EmptyState icon={Check} title="Nothing to decide" description="Requests from people you manage appear here." /></Panel>;
  return (
    <Panel title="Waiting for your decision">
      <ul className="divide-y">
        {requests.map(r => (
          <li key={r.id} className="flex flex-wrap items-start gap-x-4 gap-y-3 px-4 py-4">
            <PersonAvatar name={r.user.name} image={r.user.image} />
            <div className="min-w-0 flex-1 basis-56 text-[13px]">
              <p className="text-[13.5px] font-medium">{r.user.name}</p>
              <p>{range(r.startDate, r.endDate)} · {r.isHalfDay ? "half day" : daysText(r.duration, number)}</p>
              <p className="text-muted-foreground">
                {r.typeName}
                {r.available !== null && (r.available >= r.duration ? `, ${daysText(r.available - r.duration, number)} left after this` : <span className="text-destructive">, only {daysText(Math.max(0, r.available), number)} left</span>)}
              </p>
              {r.reason && <p className="mt-1 break-words text-muted-foreground">“{r.reason}”</p>}
              <div className="mt-2 flex gap-2 rounded-lg border bg-muted/40 px-3 py-2">
                <Users aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                {r.alsoAway.length === 0 ? <p className="text-muted-foreground">Nobody else on the team is away then.</p> : (
                  <div className="min-w-0">
                    <p className="font-medium">Also away then</p>
                    <ul className="text-muted-foreground">{r.alsoAway.map(a => <li key={a.id}>{a.name}, {range(a.startDate, a.endDate)}{a.status === "PENDING" && " (not approved yet)"}</li>)}</ul>
                  </div>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" disabled={busy !== null} aria-label={`Decline ${r.user.name}`} onClick={() => decide(r, "REJECTED")}><X /> Decline</Button>
              <Button disabled={busy !== null} aria-label={`Approve ${r.user.name}`} onClick={() => decide(r, "APPROVED")}><Check /> Approve</Button>
            </div>
          </li>
        ))}
      </ul>
      <ShowMore list={list} />
    </Panel>
  );
}
