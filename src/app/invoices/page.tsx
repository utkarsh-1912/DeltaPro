"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { Check, FileText, Loader2, Pencil, Plus, Send, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { Callout, EmptyState, FieldLabel, PageHeader, PageSkeleton, Panel, PersonAvatar, Segmented, Stat, StatGrid, StatusPill } from "@/components/page";
import { useRegion } from "@/components/region";
import { ShowMore, usePaged } from "@/components/paged";
import { UpgradeNotice, api, useApi } from "@/components/use-api";
import { Confirm, CurrencyInput, FormError, MoneyByCurrency, useToday, type CurrencyTotal } from "@/components/pay/shared";

type Line = { description: string; quantity: number; rate: number; amount: number };
type Invoice = {
  id: string; userId: string; number: string; periodStart: string; periodEnd: string; currency: string; lines: Line[]; total: number; note: string | null;
  status: "DRAFT" | "SUBMITTED" | "APPROVED" | "REJECTED" | "PAID"; submittedAt: string | null; decidedAt: string | null; decisionNote: string | null; paidAt: string | null;
  user: { id: string; name: string | null; email: string; image: string | null; profile: { designation: string | null; location: { country: string } | null } | null }; approver: { name: string | null } | null;
};
type InvoiceList = { canCreate: boolean; canReview: boolean; currency: string; totals: CurrencyTotal[] };
const LABEL: Record<Invoice["status"], string> = { DRAFT: "Draft", SUBMITTED: "Waiting for review", APPROVED: "Approved, not paid", REJECTED: "Needs changes", PAID: "Paid" };
const DONE = { submit: "Invoice sent", approve: "Invoice approved", reject: "Sent back for changes", pay: "Marked as paid" };
type Action = keyof typeof DONE;

function Editor({ invoice, currency: suggested, onClose, onSaved }: { invoice?: Invoice; currency: string; onClose: () => void; onSaved: (id: string) => void }) {
  const { toast } = useToast();
  const today = useToday();
  const [form, setForm] = React.useState({
    number: invoice?.number ?? "", periodStart: invoice?.periodStart.slice(0, 10) ?? `${today.slice(0, 8)}01`, periodEnd: invoice?.periodEnd.slice(0, 10) ?? today, currency: invoice?.currency ?? suggested, note: invoice?.note ?? "",
  });
  const [lines, setLines] = React.useState(invoice ? invoice.lines.map(l => ({ description: l.description, quantity: String(l.quantity), rate: String(l.rate) })) : [{ description: "", quantity: "1", rate: "" }]);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const set = (k: keyof typeof form, v: string) => setForm(f => ({ ...f, [k]: v }));
  const setLine = (i: number, patch: Partial<(typeof lines)[number]>) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const json = { ...form, note: form.note || null, lines: lines.map(l => ({ description: l.description, quantity: Number(l.quantity), rate: Number(l.rate) })) };
      const saved = await api<Invoice>(invoice ? `/api/invoices/${invoice.id}` : "/api/invoices", { method: invoice ? "PUT" : "POST", json });
      toast({ title: "Draft saved", description: "Check it, then send it for review." });
      onSaved(saved.id);
    } catch (err: any) {
      setError(err.message);
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={save} className="space-y-5">
          <DialogHeader><DialogTitle>{invoice ? `Edit invoice ${invoice.number}` : "New invoice"}</DialogTitle><DialogDescription>Saved as a draft. You see the total before you send it.</DialogDescription></DialogHeader>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5"><FieldLabel htmlFor="in-number">Invoice number</FieldLabel><Input id="in-number" required maxLength={40} value={form.number} onChange={e => set("number", e.target.value)} placeholder="2027-001" /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="in-currency">Currency</FieldLabel><CurrencyInput id="in-currency" value={form.currency} onChange={v => set("currency", v)} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="in-start">First day covered</FieldLabel><Input id="in-start" type="date" required value={form.periodStart} onChange={e => set("periodStart", e.target.value)} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="in-end">Last day covered</FieldLabel><Input id="in-end" type="date" required min={form.periodStart} value={form.periodEnd} onChange={e => set("periodEnd", e.target.value)} /></div>
          </div>
          <fieldset className="space-y-3">
            <legend className="text-[12.5px] font-medium">Lines</legend>
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 sm:grid-cols-[1fr_90px_120px_auto]">
                <div className="col-span-3 space-y-1 sm:col-span-1"><FieldLabel htmlFor={`in-d${i}`}>Description</FieldLabel><Input id={`in-d${i}`} required maxLength={200} value={l.description} onChange={e => setLine(i, { description: e.target.value })} placeholder="Design work, hours" /></div>
                <div className="space-y-1"><FieldLabel htmlFor={`in-q${i}`}>Quantity</FieldLabel><Input id={`in-q${i}`} type="number" inputMode="decimal" min={0} step="any" required value={l.quantity} onChange={e => setLine(i, { quantity: e.target.value })} /></div>
                <div className="space-y-1"><FieldLabel htmlFor={`in-r${i}`}>Rate</FieldLabel><Input id={`in-r${i}`} type="number" inputMode="decimal" min={0} step="any" required value={l.rate} onChange={e => setLine(i, { rate: e.target.value })} /></div>
                <Button type="button" size="icon" variant="ghost" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 /></Button>
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" disabled={lines.length >= 50} onClick={() => setLines([...lines, { description: "", quantity: "1", rate: "" }])}><Plus /> Add a line</Button>
          </fieldset>
          <div className="space-y-1.5"><FieldLabel htmlFor="in-note">Note (optional)</FieldLabel><Textarea id="in-note" rows={2} maxLength={1000} value={form.note} onChange={e => set("note", e.target.value)} placeholder="Tax number, payment terms or a reference" /></div>
          <FormError>{error}</FormError>
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} Save draft</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Details({ invoice: v, mine, canReview, onClose, onEdit, onChanged }: { invoice: Invoice; mine: boolean; canReview: boolean; onClose: () => void; onEdit: () => void; onChanged: () => void }) {
  const { toast } = useToast();
  const { money, number, range, moment, country } = useRegion();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [note, setNote] = React.useState<string | null>(null); // null until "Send back" is chosen
  const [asking, setAsking] = React.useState<"delete" | "pay" | null>(null);
  const run = async (action: Action | "delete") => {
    setBusy(action);
    setError(null);
    try {
      await api(`/api/invoices/${v.id}`, action === "delete" ? { method: "DELETE" } : { method: "PATCH", json: { action, note: action === "reject" ? note : null } });
      toast({ title: action === "delete" ? "Draft deleted" : DONE[action], description: `Invoice ${v.number}` });
      setNote(null);
      onChanged();
      if (action === "delete") onClose();
    } catch (e: any) {
      setError(e.message);
      onChanged();
    } finally {
      setBusy(null);
    }
  };
  const editable = mine && (v.status === "DRAFT" || v.status === "REJECTED");
  const spin = (a: string) => busy === a && <Loader2 className="animate-spin" />;
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Invoice {v.number}</DialogTitle>
          <DialogDescription>{v.user.name ?? v.user.email}{v.user.profile?.location && `, ${country(v.user.profile.location.country)}`}. Work from {range(v.periodStart, v.periodEnd)}.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground"><StatusPill status={v.status} label={LABEL[v.status]} />{v.submittedAt && <span>Sent {moment(v.submittedAt)}</span>}{v.paidAt && <span>Paid {moment(v.paidAt, "date")}</span>}</div>
        {v.decisionNote && <Callout tone={v.status === "REJECTED" ? "warn" : "info"} title={`${v.approver?.name ?? "Reviewer"} wrote`}>{v.decisionNote}</Callout>}
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-[13px]">
            <thead className="border-b"><tr><th className="table-head">Description</th><th className="table-head text-right">Quantity</th><th className="table-head text-right">Rate</th><th className="table-head text-right">Amount</th></tr></thead>
            <tbody>{v.lines.map((l, i) => <tr key={i} className="table-row"><td className="table-cell">{l.description}</td><td className="table-cell text-right tabular-nums">{number(l.quantity, 4)}</td><td className="table-cell text-right tabular-nums">{number(l.rate, 4)}</td><td className="table-cell whitespace-nowrap text-right tabular-nums">{money(l.amount, v.currency)}</td></tr>)}</tbody>
            <tfoot><tr className="border-t font-semibold"><td className="table-cell" colSpan={3}>Total</td><td className="table-cell whitespace-nowrap text-right tabular-nums">{money(v.total, v.currency)}</td></tr></tfoot>
          </table>
        </div>
        {v.note && <p className="whitespace-pre-wrap text-[13px]">{v.note}</p>}
        {note !== null && <div className="space-y-1.5"><FieldLabel htmlFor="in-why">What needs to change</FieldLabel><Textarea id="in-why" autoFocus rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></div>}
        <FormError>{error}</FormError>
        <DialogFooter className="gap-2">
          {editable && v.status === "DRAFT" && <Button variant="ghost" disabled={!!busy} onClick={() => setAsking("delete")}><Trash2 /> Delete draft</Button>}
          {editable && <Button variant="outline" disabled={!!busy} onClick={onEdit}><Pencil /> Edit</Button>}
          {editable && <Button disabled={!!busy} onClick={() => run("submit")}>{spin("submit") || <Send />} Send for review</Button>}
          {canReview && !mine && v.status === "SUBMITTED" && (note === null ? (
            <><Button variant="outline" disabled={!!busy} onClick={() => setNote("")}><X /> Send back</Button><Button disabled={!!busy} onClick={() => run("approve")}>{spin("approve") || <Check />} Approve {money(v.total, v.currency)}</Button></>
          ) : (
            <><Button variant="ghost" disabled={!!busy} onClick={() => setNote(null)}>Cancel</Button><Button variant="destructive" disabled={!!busy || !note.trim()} onClick={() => run("reject")}>{spin("reject")} Send back for changes</Button></>
          ))}
          {canReview && !mine && v.status === "APPROVED" && <Button disabled={!!busy} onClick={() => setAsking("pay")}>{spin("pay") || <Check />} Mark as paid</Button>}
        </DialogFooter>
        {asking === "delete" && <Confirm destructive title="Delete this draft?" body={`Invoice ${v.number} and its lines are deleted. This can’t be undone.`} action="Delete draft" onClose={() => setAsking(null)} onConfirm={() => run("delete")} />}
        {asking === "pay" && <Confirm title="Have you sent the money?" body={`This records that you paid ${v.user.name ?? v.user.email} ${money(v.total, v.currency)}. DeltaPro doesn’t send it. It can’t be undone.`} action="Mark as paid" onClose={() => setAsking(null)} onConfirm={() => run("pay")} />}
      </DialogContent>
    </Dialog>
  );
}

function InvoicesScreen() {
  const { data: session } = useSession();
  const { money, range } = useRegion();
  const [filter, setFilter] = React.useState<"open" | "all">("open");
  const list = usePaged<Invoice, InvoiceList>(`/api/invoices?filter=${filter}`, { field: "invoices" });
  const [openId, setOpenId] = React.useState<string | null>(null);
  // Read on its own: an invoice that was just paid is no longer in the list of unpaid ones.
  const chosen = useApi<Invoice>(openId ? `/api/invoices/${openId}` : null);
  const [editing, setEditing] = React.useState<Invoice | "new" | null>(null);
  const wantsNew = useSearchParams().get("new"), allowed = list.page?.canCreate;
  React.useEffect(() => { if (wantsNew && allowed) setEditing("new"); }, [wantsNew, allowed]);
  if (!list.page && !list.error) return <PageSkeleton />;
  if (list.error?.status === 402) return <div className="space-y-6"><PageHeader title="Invoices" /><UpgradeNotice error={list.error} isAdmin={session?.user?.role === "ADMIN"} /></div>;
  if (!list.page) return <div className="space-y-6"><PageHeader title="Invoices" /><div className="surface"><EmptyState icon={FileText} title="Couldn’t load invoices" description={list.error?.message} action={<Button variant="outline" onClick={list.reload}>Try again</Button>} /></div></div>;
  const { totals, canCreate, canReview, currency } = list.page;
  const uid = session?.user?.id;
  const rows = list.items;
  const open = chosen.data?.id === openId ? chosen.data : rows.find(v => v.id === openId);
  const refresh = () => { chosen.reload(); return list.reload(); };
  const of = (s: string) => totals.filter(t => t.status === s);
  const count = (s: string) => { const n = of(s).reduce((a, t) => a + t.count, 0); return `${n} ${n === 1 ? "invoice" : "invoices"}`; };
  return (
    <div className="space-y-6">
      <PageHeader title="Invoices" description={canReview ? "What contractors ask to be paid. DeltaPro records payments and doesn’t send money." : "Send what you are owed for your work, and see when it is approved and paid."} actions={canCreate && <Button onClick={() => setEditing("new")}><Plus /> New invoice</Button>} />
      <StatGrid>
        <Stat label="Waiting for review" value={<MoneyByCurrency totals={of("SUBMITTED")} />} hint={count("SUBMITTED")} />
        <Stat label="Approved, not paid" value={<MoneyByCurrency totals={of("APPROVED")} />} hint={count("APPROVED")} />
        <Stat label="Paid" value={<MoneyByCurrency totals={of("PAID")} />} hint={count("PAID")} />
      </StatGrid>
      <Panel title={canReview ? "All invoices" : "My invoices"} actions={<Segmented size="sm" value={filter} onChange={setFilter} options={[{ value: "open", label: "Not paid" }, { value: "all", label: "All" }]} />}>
        {rows.length === 0 ? (
          <EmptyState icon={FileText} title={totals.length ? "Everything is paid" : "No invoices yet"} description={canCreate ? "Write one for the work you have done." : canReview ? "Contractors write them here. Set someone’s worker type to contractor in the directory first." : "Only contractors send invoices. Employees are paid through payroll."} action={canCreate ? <Button variant="outline" onClick={() => setEditing("new")}>New invoice</Button> : undefined} />
        ) : (
          <ul className="divide-y">
            {rows.map(v => (
              <li key={v.id}>
                <button type="button" onClick={() => setOpenId(v.id)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 text-left text-[13px] hover:bg-muted/50">
                  {canReview && <PersonAvatar name={v.user.name} image={v.user.image} size="sm" />}
                  <span className="min-w-0 flex-1 basis-48"><span className="block font-medium">{canReview ? `${v.user.name ?? v.user.email}, ${v.number}` : v.number}</span><span className="block text-[12.5px] text-muted-foreground">{range(v.periodStart, v.periodEnd)}</span></span>
                  <span className="font-medium tabular-nums">{money(v.total, v.currency)}</span>
                  <StatusPill status={v.status} label={LABEL[v.status]} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <ShowMore list={list} label="Show older invoices" />
      </Panel>
      {open && !editing && <Details key={open.id} invoice={open} mine={open.userId === uid} canReview={canReview} onClose={() => setOpenId(null)} onEdit={() => setEditing(open)} onChanged={refresh} />}
      {editing && <Editor invoice={editing === "new" ? undefined : editing} currency={currency} onClose={() => setEditing(null)} onSaved={id => { refresh().then(() => { setEditing(null); setOpenId(id); }); }} />}
    </div>
  );
}

export default function InvoicesPage() {
  return <React.Suspense fallback={<PageSkeleton />}><InvoicesScreen /></React.Suspense>;
}
