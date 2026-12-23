"use client";

import * as React from "react";
import { ChevronDown, Download, History, Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { DescriptionList, EmptyState, PageHeader, PageSkeleton, PersonAvatar, Skeleton } from "@/components/page";
import { ShowMore, usePaged } from "@/components/paged";
import { ApiError, useApi } from "@/components/use-api";
import { useRegion } from "@/components/region";
import { FormError, LoadError, messageOf, useMe } from "@/components/work/shared";
import { Choice } from "@/components/work/tasks";
import { cn } from "@/lib/utils";

type Entry = { id: string; at: string; actor: { id: string; name: string } | null; action: string; sentence: string; entityType: string; entityId: string; details: unknown };
type Options = { actions: { value: string; label: string }[]; people: { id: string; name: string }[]; automatic: boolean };
const ANY = "any";

function EntryRow({ e }: { e: Entry }) {
  const fmt = useRegion();
  const [open, setOpen] = React.useState(false);
  const who = e.actor?.name ?? "DeltaPro";
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <PersonAvatar name={who} size="sm" />
        <span className="min-w-0 flex-1 break-words text-[13.5px]"><span className="font-medium">{who}</span> {e.sentence}<time dateTime={e.at} title={fmt.ago(e.at)} className="mt-0.5 block text-[12px] text-muted-foreground">{fmt.moment(e.at)}</time></span>
        <ChevronDown aria-hidden className={cn("mt-1 h-4 w-4 shrink-0 text-muted-foreground", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-3 border-t bg-muted/30 px-4 py-3">
          <DescriptionList items={[{ label: "Action", value: e.action }, { label: "Record", value: e.entityType }, { label: "Record ID", value: <span className="break-all">{e.entityId}</span> }]} />
          {e.details === null ? <p className="text-[12.5px] text-muted-foreground">No other details were recorded.</p> : <pre className="max-h-72 overflow-auto rounded-lg border bg-background p-3 text-[12px]">{JSON.stringify(e.details, null, 2)}</pre>}
        </div>
      )}
    </li>
  );
}

function AuditLog() {
  const fmt = useRegion();
  const { toast } = useToast();
  const [f, setF] = React.useState({ actorId: ANY, action: ANY, from: "", to: "" });
  const [exporting, setExporting] = React.useState(false);
  const options = useApi<Options>("/api/audit/options");
  const query = new URLSearchParams([...(f.actorId !== ANY ? [["actorId", f.actorId]] : []), ...(f.action !== ANY ? [["action", f.action]] : []), ...(f.from ? [["from", f.from]] : []), ...(f.to ? [["to", f.to]] : [])]).toString();
  const wrongOrder = !!f.from && !!f.to && f.from > f.to;
  const list = usePaged<Entry>(wrongOrder ? null : `/api/audit?${query}`);
  const items = list.items;
  const change = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const filtered = query !== "";

  // The answer is a file, not JSON, so this can't go through api().
  const download = async () => {
    setExporting(true);
    try {
      const res = await fetch(`/api/audit/export?${query}`, { method: "POST" });
      if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error || "The export failed. Try again.");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `audit-log-${fmt.today()}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { toast({ variant: "destructive", title: "The log wasn’t exported", description: messageOf(e) }); }
    finally { setExporting(false); }
  };

  const header = (
    <PageHeader title="Audit log" description="Who changed what, and when. Entries can’t be edited here." actions={<Button variant="outline" disabled={exporting || !items.length} onClick={download}>{exporting ? <Loader2 className="animate-spin" /> : <Download />} Export CSV</Button>} />
  );
  if (list.error?.status === 402) return <div className="space-y-5"><PageHeader title="Audit log" /><LoadError error={list.error} what="the audit log" onRetry={list.reload} /></div>;
  return (
    <div className="space-y-5">
      {header}
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full sm:w-48"><Choice label="Person" value={f.actorId} onChange={actorId => change({ actorId })} options={[{ value: ANY, label: "Anyone" }, ...(options.data?.automatic ? [{ value: "none", label: "DeltaPro (automatic)" }] : []), ...(options.data?.people ?? []).map(p => ({ value: p.id, label: p.name }))]} /></div>
        <div className="w-full sm:w-60"><Choice label="Action" value={f.action} onChange={action => change({ action })} options={[{ value: ANY, label: "Any action" }, ...(options.data?.actions ?? [])]} /></div>
        <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">From<Input type="date" className="w-auto" value={f.from} max={f.to || undefined} onChange={e => change({ from: e.target.value })} /></label>
        <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">To<Input type="date" className="w-auto" value={f.to} min={f.from || undefined} onChange={e => change({ to: e.target.value })} /></label>
        {filtered && <Button variant="ghost" onClick={() => change({ actorId: ANY, action: ANY, from: "", to: "" })}>Clear filters</Button>}
      </div>
      <FormError message={wrongOrder ? "The first day must be before the last day." : options.error ? `The person and action filters didn’t load. ${options.error.message}` : null} />
      {wrongOrder ? null : list.error ? <LoadError error={list.error} what="the audit log" onRetry={list.reload} /> : list.loading ? <Skeleton className="h-96" /> : items.length === 0 ? (
        <div className="surface"><EmptyState icon={History} title={filtered ? "Nothing matches these filters" : "Nothing recorded yet"} description={filtered ? "Try a wider date range or fewer filters." : "Changes to people, pay, rotas and settings appear here as they happen."} /></div>
      ) : (
        <>
          <ul className="surface divide-y overflow-hidden">{items.map(e => <EntryRow key={e.id} e={e} />)}</ul>
          <ShowMore list={list} label="Show older entries" className="flex flex-col items-center gap-2" />
        </>
      )}
      <p className="text-[12.5px] text-muted-foreground">Days follow your organization’s time zone. Pay amounts, ID numbers and secrets are hidden. An export holds up to 10,000 entries and is itself recorded.</p>
    </div>
  );
}

export default function AuditPage() {
  const me = useMe();
  if (!me.id) return <PageSkeleton />;
  if (!me.isHr) return <div className="surface"><EmptyState icon={Lock} title="Only HR and admins can read the audit log" /></div>;
  return <AuditLog />;
}
