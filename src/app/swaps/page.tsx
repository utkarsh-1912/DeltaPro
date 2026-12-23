"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowLeftRight, Check, Loader2, Plus, Repeat, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, FieldLabel, PageHeader, PageSkeleton, PageTabs, PersonAvatar, StatusPill, Tag } from "@/components/page";
import { api, useApi } from "@/components/use-api";
import { type RotaView } from "@/components/scheduling/shared";
import { useRegion } from "@/components/region";

type SwapRequest = {
  id: string;
  kind: "SHIFT" | "WEEKEND";
  status: string;
  reason: string | null;
  decisionNote: string | null;
  createdAt: string;
  rota: { id: string; team: string; startDate: string; endDate: string };
  requester: { memberId: string; name: string };
  target: { memberId: string; name: string };
  can: { accept: boolean; approve: boolean; cancel: boolean };
};
type Mine = { shifts: { rotaId: string; team: string; startDate: string; endDate: string }[] };

const STATUS_LABEL: Record<string, string> = {
  PENDING_PEER: "Waiting for colleague",
  PENDING_MANAGER: "Waiting for manager",
  APPROVED: "Approved",
  DECLINED: "Declined",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

function NewRequest({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const fmt = useRegion();
  const { toast } = useToast();
  const { data: session } = useSession();
  const mine = useApi<Mine>("/api/scheduling/me");
  const rotas = [...new Map((mine.data?.shifts ?? []).map(s => [s.rotaId, s])).values()];
  const [rotaId, setRotaId] = React.useState("");
  const [kind, setKind] = React.useState<"SHIFT" | "WEEKEND">("SHIFT");
  const [target, setTarget] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const rota = useApi<RotaView>(rotaId ? `/api/scheduling/rotas/${rotaId}` : null);
  const colleagues = (rota.data?.members ?? []).filter(m => m.userId !== session?.user?.id);

  React.useEffect(() => {
    if (!rotaId && rotas[0]) setRotaId(rotas[0].rotaId);
  }, [rotas[0]?.rotaId, rotaId]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    setSaving(true);
    try {
      await api("/api/scheduling/swaps", { method: "POST", json: { generationId: rotaId, kind, targetMemberId: target, reason: reason || null } });
      toast({ title: "Request sent", description: "Your colleague gets a notification. A manager approves it after they accept." });
      onSaved();
    } catch (e: any) {
      toast({ variant: "destructive", title: "Not sent", description: e.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Ask for a swap</DialogTitle><DialogDescription>Your colleague accepts first, then your team’s manager approves. The swap applies when it’s approved.</DialogDescription></DialogHeader>
        {mine.loading ? <Loader2 className="h-4 w-4 animate-spin" /> : rotas.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">You have no upcoming published shifts to swap.</p>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5"><FieldLabel>Rota</FieldLabel>
              <Select value={rotaId} onValueChange={v => { setRotaId(v); setTarget(""); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{rotas.map(r => <SelectItem key={r.rotaId} value={r.rotaId}>{r.team} · {fmt.range(r.startDate, r.endDate)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><FieldLabel>What to swap</FieldLabel>
              <Select value={kind} onValueChange={v => setKind(v as any)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="SHIFT">My shift for this period</SelectItem><SelectItem value="WEEKEND">My weekend cover</SelectItem></SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><FieldLabel>With</FieldLabel>
              <Select value={target} onValueChange={setTarget} disabled={!rota.data}>
                <SelectTrigger><SelectValue placeholder={rota.loading ? "Loading…" : "Pick a colleague"} /></SelectTrigger>
                <SelectContent>{colleagues.map(m => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><FieldLabel htmlFor="reason">Reason (optional)</FieldLabel><Textarea id="reason" value={reason} onChange={e => setReason(e.target.value)} placeholder="Family event on the 14th" /></div>
          </div>
        )}
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!rotaId || !target || saving} onClick={submit}>{saving && <Loader2 className="animate-spin" />} Send request</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SwapsScreen() {
  const fmt = useRegion();
  const { toast } = useToast();
  const search = useSearchParams();
  const list = useApi<SwapRequest[]>("/api/scheduling/swaps");
  const [tab, setTab] = React.useState<"action" | "open" | "all">("action");
  const [creating, setCreating] = React.useState(!!search.get("new"));
  const [busy, setBusy] = React.useState<string | null>(null);

  if (list.loading && !list.data) return <PageSkeleton />;
  const rows = list.data ?? [];
  const needsMe = rows.filter(r => r.can.accept || r.can.approve);
  const open = rows.filter(r => r.status.startsWith("PENDING"));
  const shown = tab === "action" ? needsMe : tab === "open" ? open : rows;

  const act = async (id: string, action: string) => {
    setBusy(id + action);
    try {
      await api(`/api/scheduling/swaps/${id}`, { method: "PATCH", json: { action } });
      toast({ title: action === "approve" ? "Swap approved and applied" : action === "accept" ? "Accepted. Your manager will approve it." : "Done" });
      list.reload();
    } catch (e: any) {
      toast({ variant: "destructive", title: "Couldn’t update", description: e.message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Swap requests"
        description="Trade a shift or weekend with a colleague. They accept, a manager approves, and the rota updates."
        actions={<Button onClick={() => setCreating(true)}><Plus /> Ask for a swap</Button>}
      />
      <PageTabs value={tab} onChange={setTab} tabs={[{ value: "action", label: "Needs you", count: needsMe.length }, { value: "open", label: "Open", count: open.length }, { value: "all", label: "All", count: rows.length }]} />
      <div className="surface">
        {shown.length === 0 ? (
          <EmptyState icon={Repeat} title={tab === "action" ? "Nothing waiting for you" : "No swap requests"} description="Requests you send or receive show up here." />
        ) : (
          <ul className="divide-y">
            {shown.map(r => (
              <li key={r.id} className="flex flex-wrap items-center gap-4 px-4 py-3">
                <div className="flex items-center -space-x-1.5"><PersonAvatar name={r.requester.name} size="sm" className="ring-2 ring-background" /><PersonAvatar name={r.target.name} size="sm" className="ring-2 ring-background" /></div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px]"><span className="font-medium">{r.requester.name}</span> <ArrowLeftRight className="mx-1 inline h-3 w-3 text-muted-foreground" /> <span className="font-medium">{r.target.name}</span> <Tag className="ml-1">{r.kind === "SHIFT" ? "Shift" : "Weekend"}</Tag></p>
                  <p className="text-[12.5px] text-muted-foreground">{r.rota.team} · {fmt.range(r.rota.startDate, r.rota.endDate)} · {fmt.ago(r.createdAt)}{r.reason ? ` · “${r.reason}”` : ""}</p>
                </div>
                <StatusPill status={r.status} label={STATUS_LABEL[r.status]} />
                <div className="flex gap-1.5">
                  {r.can.accept && <><Button size="sm" variant="outline" disabled={!!busy} onClick={() => act(r.id, "decline")}><X /> Decline</Button><Button size="sm" disabled={!!busy} onClick={() => act(r.id, "accept")}><Check /> Accept</Button></>}
                  {r.can.approve && <><Button size="sm" variant="outline" disabled={!!busy} onClick={() => act(r.id, "reject")}><X /> Reject</Button><Button size="sm" disabled={!!busy} onClick={() => act(r.id, "approve")}><Check /> Approve</Button></>}
                  {r.can.cancel && <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => act(r.id, "cancel")}>Cancel</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {creating && <NewRequest onClose={() => setCreating(false)} onSaved={() => { setCreating(false); list.reload(); }} />}
    </div>
  );
}

export default function SwapsPage() {
  return <React.Suspense fallback={<PageSkeleton />}><SwapsScreen /></React.Suspense>;
}
