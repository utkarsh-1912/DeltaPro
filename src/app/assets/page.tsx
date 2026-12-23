"use client";

import * as React from "react";
import { useSession } from "next-auth/react";
import { Laptop, Loader2, Pencil, Plus, Search, Undo2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, FieldLabel, PageHeader, PageSkeleton, PersonAvatar, Stat, StatGrid, StatusPill, Toolbar } from "@/components/page";
import { useRegion } from "@/components/region";
import { ShowMore, usePaged, useSettled } from "@/components/paged";
import { UpgradeNotice, api } from "@/components/use-api";
import { Confirm, CurrencyInput, FormError, MoneyByCurrency, amountStep, sentence } from "@/components/pay/shared";
import { usePeople } from "@/components/work/shared";

const CATEGORIES = ["LAPTOP", "MONITOR", "PHONE", "ACCESS_CARD", "HEADSET", "FURNITURE", "OTHER"];
const STATUSES = ["AVAILABLE", "ASSIGNED", "IN_REPAIR", "RETIRED"];
const TONE: Record<string, string> = { AVAILABLE: "ACTIVE", ASSIGNED: "ASSIGNED", IN_REPAIR: "PENDING", RETIRED: "RETIRED" };

type Asset = {
  id: string; tag: string; name: string; category: string; serialNumber: string | null; purchaseDate: string | null; cost: number | null; currency: string | null; notes: string | null;
  status: string; assignedAt: string | null; assignedTo: { id: string; name: string | null; email: string; image: string | null } | null;
};

function AssetDialog({ asset, onClose, onSaved }: { asset?: Asset; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const { region } = useRegion();
  const [form, setForm] = React.useState({
    name: asset?.name ?? "", category: asset?.category ?? "LAPTOP", tag: asset?.tag ?? "", serialNumber: asset?.serialNumber ?? "",
    purchaseDate: asset?.purchaseDate?.slice(0, 10) ?? "", cost: asset?.cost === null || asset?.cost === undefined ? "" : String(asset.cost), currency: asset?.currency ?? region.currency, notes: asset?.notes ?? "",
  });
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const set = (k: keyof typeof form, v: string) => setForm(f => ({ ...f, [k]: v }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const json = { name: form.name, category: form.category, serialNumber: form.serialNumber || null, purchaseDate: form.purchaseDate || null, notes: form.notes || null, cost: form.cost ? Number(form.cost) : null, currency: form.cost ? form.currency : null };
    try {
      if (asset) await api(`/api/assets/${asset.id}`, { method: "PATCH", json });
      else await api("/api/assets", { method: "POST", json: { ...json, tag: form.tag || undefined } });
      toast({ title: asset ? "Asset saved" : "Asset added", description: form.name });
      onSaved();
    } catch (err: any) {
      setError(err.message);
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader><DialogTitle>{asset ? `Edit ${asset.tag}` : "Add asset"}</DialogTitle><DialogDescription>{asset ? "Who has it and its status are changed from the list." : "Leave the tag empty to number it automatically, like LAP-0001."}</DialogDescription></DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="as-name">Name</FieldLabel><Input id="as-name" required maxLength={120} value={form.name} onChange={e => set("name", e.target.value)} placeholder="ThinkPad X1" /></div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5"><FieldLabel htmlFor="as-category">Category</FieldLabel>
              <Select value={form.category} onValueChange={v => set("category", v)}><SelectTrigger id="as-category"><SelectValue /></SelectTrigger><SelectContent>{CATEGORIES.map(c => <SelectItem key={c} value={c}>{sentence(c)}</SelectItem>)}</SelectContent></Select>
            </div>
            <div className="space-y-1.5"><FieldLabel htmlFor="as-tag">Tag</FieldLabel><Input id="as-tag" maxLength={30} disabled={!!asset} value={form.tag} onChange={e => set("tag", e.target.value)} placeholder="Automatic" /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="as-serial">Serial number</FieldLabel><Input id="as-serial" maxLength={80} value={form.serialNumber} onChange={e => set("serialNumber", e.target.value)} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="as-date">Bought on</FieldLabel><Input id="as-date" type="date" value={form.purchaseDate} onChange={e => set("purchaseDate", e.target.value)} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="as-cost">Cost</FieldLabel><Input id="as-cost" type="number" inputMode="decimal" min={0} step={amountStep(form.currency)} value={form.cost} onChange={e => set("cost", e.target.value)} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="as-currency">Currency</FieldLabel><CurrencyInput id="as-currency" required={!!form.cost} value={form.currency} onChange={v => set("currency", v)} /></div>
          </div>
          <div className="space-y-1.5"><FieldLabel htmlFor="as-notes">Notes (optional)</FieldLabel><Input id="as-notes" maxLength={1000} value={form.notes} onChange={e => set("notes", e.target.value)} /></div>
          <FormError>{error}</FormError>
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} {asset ? "Save asset" : "Add asset"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AssignDialog({ asset, onClose, onSaved }: { asset: Asset; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const people = usePeople();
  const [userId, setUserId] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api(`/api/assets/${asset.id}/assign`, { method: "POST", json: { userId } });
      toast({ title: "Asset assigned", description: asset.name });
      onSaved();
    } catch (err: any) {
      setError(err.message);
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader><DialogTitle>Who gets {asset.tag}?</DialogTitle><DialogDescription>{asset.name}. They are told when you assign it.</DialogDescription></DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="as-person">Person</FieldLabel>
            <Select value={userId} onValueChange={setUserId} disabled={!people.data}>
              <SelectTrigger id="as-person"><SelectValue placeholder={people.data || people.error ? "Choose a person" : "Loading people…"} /></SelectTrigger>
              <SelectContent>{(people.data ?? []).filter(p => p.isActive !== false).map(p => <SelectItem key={p.id} value={p.id}>{p.name ?? p.email}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <FormError>{error ?? people.error?.message}</FormError>
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!userId || saving}>{saving && <Loader2 className="animate-spin" />} Assign asset</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function AssetsPage() {
  const { data: session, status: auth } = useSession();
  const { toast } = useToast();
  const { money, moment } = useRegion();
  const isHr = ["ADMIN", "HR"].includes(session?.user?.role ?? "");
  const [q, setQ] = React.useState("");
  const [status, setStatus] = React.useState("ALL");
  const [editing, setEditing] = React.useState<Asset | "new" | null>(null);
  const [assigning, setAssigning] = React.useState<Asset | null>(null);
  const [retiring, setRetiring] = React.useState<Asset | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const needle = useSettled(q.trim());
  const filter = new URLSearchParams({ ...(needle ? { q: needle } : {}), ...(status !== "ALL" ? { status } : {}) });
  const list = usePaged<Asset, { counts: Record<string, number>; costs: { currency: string; amount: number }[] }>(`/api/assets?${filter}`);
  if (auth === "loading" || (!list.page && !list.error)) return <PageSkeleton />;
  if (list.error?.status === 402) return <div className="space-y-6"><PageHeader title="Assets" /><UpgradeNotice error={list.error} isAdmin={session?.user?.role === "ADMIN"} /></div>;

  const change = async (asset: Asset, json: { status: string } | { userId: null }, done: string) => {
    setBusy(asset.id);
    try {
      await api("userId" in json ? `/api/assets/${asset.id}/assign` : `/api/assets/${asset.id}`, { method: "userId" in json ? "POST" : "PATCH", json });
      toast({ title: done, description: asset.name });
    } catch (e: any) {
      toast({ variant: "destructive", title: "Couldn’t update the asset", description: e.message });
    } finally {
      setBusy(null);
      list.reload();
    }
  };
  const rows = list.items;
  const { counts = {}, costs = [] } = list.page ?? {};
  const any = Object.keys(counts).length > 0;
  const count = (s: string) => counts[s] ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader title={isHr ? "Assets" : "My equipment"} description={isHr ? "Who has which laptop, phone or card." : "Company equipment assigned to you. Tell HR if something is missing or wrong."} actions={isHr && <Button onClick={() => setEditing("new")}><Plus /> Add asset</Button>} />
      {isHr && any && (
        <StatGrid>
          <Stat label="Assigned" value={count("ASSIGNED")} />
          <Stat label="Available" value={count("AVAILABLE")} />
          <Stat label="In repair" value={count("IN_REPAIR")} />
          <Stat label="Bought for" value={<MoneyByCurrency totals={costs} />} hint="Not counting retired assets" />
        </StatGrid>
      )}
      <div className="surface">
        {isHr && (any || needle || status !== "ALL") && (
          <Toolbar>
            <div className="relative"><Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search assets" className="w-60 max-w-full pl-8" placeholder="Tag, name, serial or person" value={q} onChange={e => setQ(e.target.value)} /></div>
            <Select value={status} onValueChange={setStatus}><SelectTrigger aria-label="Status" className="w-40"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ALL">Every status</SelectItem>{STATUSES.map(s => <SelectItem key={s} value={s}>{sentence(s)}</SelectItem>)}</SelectContent></Select>
          </Toolbar>
        )}
        {rows.length === 0 ? (
          <EmptyState icon={Laptop}
            title={list.error ? "Couldn’t load assets" : any ? "Nothing matches" : isHr ? "No assets yet" : "Nothing assigned to you"}
            description={list.error?.message ?? (any ? "Try another word or status." : isHr ? "Add laptops, phones and access cards to keep track of who has them." : undefined)}
            action={list.error ? <Button variant="outline" onClick={list.reload}>Try again</Button> : undefined} />
        ) : (
          <ul className="divide-y">
            {rows.map(a => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3 text-[13px]">
                <div className="min-w-0 flex-1 basis-52">
                  <p className="font-medium">{a.name}</p>
                  <p className="text-[12.5px] text-muted-foreground"><span className="font-mono text-[11.5px]">{a.tag}</span>, {sentence(a.category).toLowerCase()}{a.serialNumber && `, serial ${a.serialNumber}`}{isHr && a.cost !== null && a.currency && `, ${money(a.cost, a.currency)}`}</p>
                </div>
                {a.assignedTo && isHr && <span className="flex items-center gap-2"><PersonAvatar name={a.assignedTo.name} image={a.assignedTo.image} size="sm" /><span>{a.assignedTo.name}</span></span>}
                {a.assignedAt && <span className="text-[12.5px] text-muted-foreground">since {moment(a.assignedAt, "date")}</span>}
                <StatusPill status={TONE[a.status] ?? a.status} label={sentence(a.status)} />
                {isHr && (
                  <div className="flex flex-wrap gap-1">
                    {a.status === "AVAILABLE" && <Button size="sm" variant="outline" onClick={() => setAssigning(a)}><UserPlus /> Assign</Button>}
                    {a.status === "ASSIGNED" && <Button size="sm" variant="outline" disabled={busy === a.id} onClick={() => change(a, { userId: null }, "Return recorded")}><Undo2 /> Record return</Button>}
                    {a.status === "AVAILABLE" && <Button size="sm" variant="ghost" disabled={busy === a.id} onClick={() => change(a, { status: "IN_REPAIR" }, "Sent for repair")}>Send for repair</Button>}
                    {a.status === "IN_REPAIR" && <Button size="sm" variant="ghost" disabled={busy === a.id} onClick={() => change(a, { status: "AVAILABLE" }, "Back in stock")}>Back in stock</Button>}
                    {(a.status === "AVAILABLE" || a.status === "IN_REPAIR") && <Button size="sm" variant="ghost" disabled={busy === a.id} onClick={() => setRetiring(a)}>Retire</Button>}
                    <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Edit ${a.tag}`} onClick={() => setEditing(a)}><Pencil /></Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <ShowMore list={list} />
      </div>
      {editing && <AssetDialog asset={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
      {assigning && <AssignDialog asset={assigning} onClose={() => setAssigning(null)} onSaved={() => { setAssigning(null); list.reload(); }} />}
      {retiring && <Confirm destructive title={`Retire ${retiring.tag}?`} body={`${retiring.name} can’t be assigned again. Its history is kept.`} action="Retire asset" onClose={() => setRetiring(null)} onConfirm={() => change(retiring, { status: "RETIRED" }, "Asset retired")} />}
    </div>
  );
}
