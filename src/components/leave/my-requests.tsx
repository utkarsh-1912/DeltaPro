"use client";

import * as React from "react";
import { Plane } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Panel, StatusPill } from "@/components/page";
import { ConfirmDialog } from "@/components/people-settings/parts";
import { useRegion } from "@/components/region";
import { DownloadCsv, ShowMore, type usePaged } from "@/components/paged";
import { api } from "@/components/use-api";
import { useToast } from "@/hooks/use-toast";
import { dayOf, daysText, type LeaveRequest } from "./types";

export function MyRequests({ list, url, onNew, onChanged }: { list: ReturnType<typeof usePaged<LeaveRequest>>; url: string; onNew: () => void; onChanged: () => void }) {
  const requests = list.items;
  const { toast } = useToast();
  const { number, range, today } = useRegion();
  const [cancelling, setCancelling] = React.useState<LeaveRequest | null>(null);
  const canCancel = (r: LeaveRequest) => r.status === "PENDING" || (r.status === "APPROVED" && dayOf(r.startDate) > today());
  const row = (r: LeaveRequest) => ({ leave: r.typeName, first_day: dayOf(r.startDate), last_day: dayOf(r.endDate), days: r.duration, status: r.status.toLowerCase(), decided_by: r.approver?.name ?? "", reason: r.reason ?? "" });
  return (
    <Panel title="My requests" actions={requests.length > 0 && <DownloadCsv size="sm" url={url} filename={`time-off-${today()}.csv`} row={row} />}>
      {requests.length === 0 ? <EmptyState icon={Plane} title="No time off yet" description="Requests you send appear here." action={<Button variant="outline" onClick={onNew}>Request time off</Button>} /> : (
        <ul className="divide-y">
          {requests.map(r => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-48">
                <p className="text-[13.5px] font-medium">{range(dayOf(r.startDate), dayOf(r.endDate))}</p>
                <p className="break-words text-[12.5px] text-muted-foreground">{r.typeName} · {r.isHalfDay ? "half day" : daysText(r.duration, number)}{r.reason ? ` · ${r.reason}` : ""}</p>
              </div>
              <div className="flex items-center gap-2">
                {r.approver?.name && r.status !== "PENDING" && <span className="text-[12px] text-muted-foreground">by {r.approver.name}</span>}
                <StatusPill status={r.status} label={r.status === "PENDING" ? "Waiting" : r.status === "REJECTED" ? "Declined" : undefined} />
                {canCancel(r) && <Button variant="ghost" size="sm" aria-label={`Cancel ${r.typeName}, ${range(dayOf(r.startDate), dayOf(r.endDate))}`} onClick={() => setCancelling(r)}>Cancel</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <ShowMore list={list} label="Show older requests" />
      {cancelling && (
        <ConfirmDialog title="Cancel this time off?" action="Cancel time off" onClose={() => setCancelling(null)} onConfirm={async () => { await api(`/api/leave/requests/${cancelling.id}`, { method: "PATCH", json: { status: "CANCELLED" } }); toast({ title: "Time off cancelled" }); setCancelling(null); onChanged(); }}>
          {cancelling.typeName}, {range(dayOf(cancelling.startDate), dayOf(cancelling.endDate))}. {cancelling.status === "APPROVED" ? "The days go back to your balance, and you’d need approval again to take them." : "Your manager will no longer see this request."}
        </ConfirmDialog>
      )}
    </Panel>
  );
}
