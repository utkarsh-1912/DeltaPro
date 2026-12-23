"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { Check, Loader2, Paperclip, Plus, Receipt, SkipForward, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Callout, EmptyState, FieldLabel, PageHeader, PageSkeleton, PageTabs, Panel, PersonAvatar, Skeleton, Stat, StatGrid, StatusPill, Tag } from "@/components/page";
import { useRegion } from "@/components/region";
import { ShowMore, usePaged } from "@/components/paged";
import { UpgradeNotice, api, useApi } from "@/components/use-api";
import { Confirm, CurrencyInput, FormError, MoneyByCurrency, amountStep, sentence, useToday, type CurrencyTotal } from "@/components/pay/shared";

const CATEGORIES = ["TRAVEL", "MEALS", "LODGING", "SUPPLIES", "INTERNET", "TRAINING", "OTHER"];
const LABEL: Record<string, string> = { SUBMITTED: "Waiting", APPROVED: "Approved", REJECTED: "Rejected", REIMBURSED: "Paid back", CANCELLED: "Cancelled" };

type View = "mine" | "review" | "team";
type Claim = {
  id: string; userId: string; title: string; category: string; amount: number; currency: string; spentOn: string; description: string | null; receiptId: string | null;
  status: string; decisionNote: string | null; createdAt: string; user: { id: string; name: string | null; email: string; image: string | null }; approver: { name: string | null } | null;
};
type Past = Pick<Claim, "id" | "title" | "category" | "amount" | "currency" | "spentOn" | "status">;
type ClaimList = { view: View; toReview: number; totals: CurrencyTotal[] };
type Context = { claim: Claim & { user: { profile: { designation: string | null; department: string | null } | null } }; recent: Past[]; similar: Past[]; paidByPayroll: boolean };

function NewClaim({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const { region } = useRegion();
  const today = useToday();
  const [form, setForm] = React.useState({ title: "", category: "TRAVEL", amount: "", currency: region.currency, spentOn: today, description: "" });
  const [file, setFile] = React.useState<File | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  // An uploaded receipt is reused if the claim itself fails and is sent again.
  const uploaded = React.useRef<{ file: File; id: string } | null>(null);
  const set = (k: keyof typeof form, v: string) => setForm(f => ({ ...f, [k]: v }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (file && uploaded.current?.file !== file) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("category", "RECEIPT");
        fd.append("title", `Receipt: ${form.title}`);
        uploaded.current = { file, id: (await api("/api/documents", { method: "POST", body: fd })).id };
      }
      await api("/api/expenses", { method: "POST", json: { ...form, amount: Number(form.amount), description: form.description || null, receiptId: file ? uploaded.current!.id : null } });
      toast({ title: "Claim sent", description: "Your approver has been told." });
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
          <DialogHeader><DialogTitle>New expense claim</DialogTitle><DialogDescription>Enter the amount in the currency you paid in.</DialogDescription></DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="ex-title">What it was for</FieldLabel><Input id="ex-title" required minLength={2} maxLength={200} value={form.title} onChange={e => set("title", e.target.value)} placeholder="Train to Lyon for a client visit" /></div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5"><FieldLabel htmlFor="ex-amount">Amount</FieldLabel><Input id="ex-amount" type="number" inputMode="decimal" min={amountStep(form.currency)} step={amountStep(form.currency)} required value={form.amount} onChange={e => set("amount", e.target.value)} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="ex-currency">Currency</FieldLabel><CurrencyInput id="ex-currency" value={form.currency} onChange={v => set("currency", v)} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="ex-category">Category</FieldLabel>
              <Select value={form.category} onValueChange={v => set("category", v)}><SelectTrigger id="ex-category"><SelectValue /></SelectTrigger><SelectContent>{CATEGORIES.map(c => <SelectItem key={c} value={c}>{sentence(c)}</SelectItem>)}</SelectContent></Select>
            </div>
            <div className="space-y-1.5"><FieldLabel htmlFor="ex-date">Date</FieldLabel><Input id="ex-date" type="date" required value={form.spentOn} onChange={e => set("spentOn", e.target.value)} /></div>
          </div>
          <div className="space-y-1.5"><FieldLabel htmlFor="ex-desc">Notes (optional)</FieldLabel><Textarea id="ex-desc" rows={2} maxLength={2000} value={form.description} onChange={e => set("description", e.target.value)} /></div>
          <div className="space-y-1.5"><FieldLabel htmlFor="ex-file">Receipt (optional)</FieldLabel><Input id="ex-file" type="file" accept="application/pdf,image/png,image/jpeg,image/webp" onChange={e => setFile(e.target.files?.[0] ?? null)} /><p className="text-[12px] text-muted-foreground">PDF, PNG, JPEG or WebP, up to 4 MB.</p></div>
          <FormError>{error}</FormError>
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} Send claim</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PastClaims({ title, claims }: { title: string; claims: Past[] }) {
  const { money, day } = useRegion();
  return (
    <div>
      <h3 className="text-[12.5px] font-medium text-muted-foreground">{title}</h3>
      {claims.length === 0 ? <p className="mt-1.5 text-[13px]">None</p> : (
        <ul className="mt-1.5 divide-y rounded-lg border text-[13px]">{claims.map(c => <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-3 px-3 py-2"><span className="min-w-0"><span className="block truncate">{c.title}</span><span className="block text-[12px] text-muted-foreground">{day(c.spentOn)}, {(LABEL[c.status] ?? c.status).toLowerCase()}</span></span><span className="tabular-nums">{money(c.amount, c.currency)}</span></li>)}</ul>
      )}
    </div>
  );
}

/** One claim at a time, with what you need to decide. Approve or reject moves on to the next. */
function Review({ list, onDecided }: { list: ReturnType<typeof usePaged<Claim, ClaimList>>; onDecided: () => void }) {
  const claims = list.items;
  const { toast } = useToast();
  const { money, day } = useRegion();
  const [skipped, setSkipped] = React.useState<string[]>([]);
  const [done, setDone] = React.useState<string[]>([]);
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const left = claims.filter(c => !done.includes(c.id));
  // Claims put off for later come back in the order they were put off.
  const claim = left.find(c => !skipped.includes(c.id)) ?? skipped.flatMap(id => left.filter(c => c.id === id))[0];
  // With every loaded claim put off, the next one is on the next page.
  const { hasMore, busy: loadingMore, loading, moreError, loadMore } = list;
  const wantsMore = hasMore && left.every(c => skipped.includes(c.id));
  React.useEffect(() => { if (wantsMore && !loadingMore && !loading && !moreError) loadMore(); });
  const context = useApi<Context>(claim ? `/api/expenses/${claim.id}` : null);
  if (!claim && hasMore) return moreError ? <div className="surface"><ShowMore list={list} label="Try again" className="flex flex-col items-center gap-2 p-6" /></div> : <Skeleton className="mx-auto h-72 max-w-2xl" />;
  if (!claim) return <div className="surface"><EmptyState icon={Check} title="Nothing to review" description="New claims from your team show up here." /></div>;
  const info = context.data?.claim.id === claim.id ? context.data : null;
  const decide = async (action: "approve" | "reject") => {
    setBusy(action);
    setError(null);
    try {
      await api(`/api/expenses/${claim.id}`, { method: "PATCH", json: { action, note: note || null } });
      toast({ title: action === "approve" ? "Approved" : "Rejected", description: `${claim.user.name}: ${claim.title}` });
      setDone(d => [...d, claim.id]);
      setNote("");
      onDecided();
    } catch (e: any) {
      setError(e.message);
      onDecided();
    } finally {
      setBusy(null);
    }
  };
  const job = info?.claim.user.profile;
  const waiting = (list.page?.toReview ?? claims.length) - (claims.length - left.length);
  return (
    <section className="surface mx-auto max-w-2xl" aria-label="Claim to review">
      <div className="flex items-center justify-between border-b px-4 py-2.5 text-[12.5px] text-muted-foreground"><span>{waiting} waiting</span>{waiting > 1 && <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => { setSkipped(s => [...s.filter(x => x !== claim.id), claim.id]); setNote(""); setError(null); }}><SkipForward /> Later</Button>}</div>
      <div className="space-y-5 p-4 sm:p-6">
        <div className="flex items-center gap-3"><PersonAvatar name={claim.user.name} image={claim.user.image} /><div className="min-w-0"><p className="text-[14px] font-medium">{claim.user.name}</p><p className="truncate text-[12.5px] text-muted-foreground">{[job?.designation, job?.department].filter(Boolean).join(", ") || claim.user.email}</p></div></div>
        <div>
          <p className="break-words text-[28px] font-semibold tabular-nums leading-tight tracking-tight">{money(claim.amount, claim.currency)}</p>
          <p className="mt-1 text-[14px]">{claim.title}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground"><Tag>{sentence(claim.category)}</Tag><span>Spent on {day(claim.spentOn)}</span></div>
          {claim.description && <p className="mt-3 whitespace-pre-wrap text-[13px]">{claim.description}</p>}
        </div>
        {claim.receiptId ? <Button asChild variant="outline"><a href={`/api/documents/${claim.receiptId}`} target="_blank" rel="noreferrer"><Paperclip /> Open receipt</a></Button> : <Callout tone="warn" title="No receipt">Reject it with a note if your policy needs one.</Callout>}
        {context.error ? <Callout tone="danger" title="Couldn’t load their other claims">{context.error.message}</Callout> : !info ? <Skeleton className="h-28" /> : (
          <>
            {info.similar.length > 0 && <Callout tone="warn" title="Possible duplicate">{info.similar.map(s => `${s.title}, ${money(s.amount, s.currency)} on ${day(s.spentOn)}`).join(". ")}.</Callout>}
            <PastClaims title={`Recent ${sentence(claim.category).toLowerCase()} claims`} claims={info.recent} />
            <p className="text-[12.5px] text-muted-foreground">{info.paidByPayroll ? "If approved, it is paid with their next payroll." : `Payroll won’t pay this one, because they aren’t paid in ${claim.currency} through it. HR pays it separately.`}</p>
          </>
        )}
        <div className="space-y-1.5"><FieldLabel htmlFor="rv-note">Note to {claim.user.name?.split(" ")[0] ?? "them"} (optional)</FieldLabel><Input id="rv-note" maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></div>
        <FormError>{error}</FormError>
        <div className="grid grid-cols-2 gap-3"><Button size="lg" variant="outline" disabled={!!busy} onClick={() => decide("reject")}>{busy === "reject" ? <Loader2 className="animate-spin" /> : <X />} Reject</Button><Button size="lg" disabled={!!busy} onClick={() => decide("approve")}>{busy === "approve" ? <Loader2 className="animate-spin" /> : <Check />} Approve</Button></div>
      </div>
    </section>
  );
}

function ExpensesScreen() {
  const { data: session, status } = useSession();
  const { toast } = useToast();
  const { money, day } = useRegion();
  const role = session?.user?.role ?? "USER";
  const isHr = ["ADMIN", "HR"].includes(role), isApprover = isHr || role === "PM";
  const wantsNew = useSearchParams().get("new");
  const [picked, setPicked] = React.useState<View | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [asking, setAsking] = React.useState<{ claim: Claim; action: "cancel" | "reimburse" } | null>(null);
  React.useEffect(() => { if (wantsNew) setCreating(true); }, [wantsNew]);
  const view: View = picked ?? (isApprover && !wantsNew ? "review" : "mine");
  const list = usePaged<Claim, ClaimList>(status === "loading" ? null : `/api/expenses?view=${view}`, { field: "claims" });

  // After switching tabs, the old list stays until the new one arrives. Don't show it under the new tab.
  if (status === "loading" || (!list.error && list.page?.view !== view)) return <PageSkeleton />;
  if (list.error?.status === 402) return <div className="space-y-6"><PageHeader title="Expenses" /><UpgradeNotice error={list.error} isAdmin={role === "ADMIN"} /></div>;
  const act = async (claim: Claim, action: "cancel" | "reimburse") => {
    setBusy(claim.id);
    try { await api(`/api/expenses/${claim.id}`, { method: "PATCH", json: { action } }); toast({ title: action === "cancel" ? "Claim cancelled" : "Marked as paid" }); }
    catch (e: any) { toast({ variant: "destructive", title: "Couldn’t update the claim", description: e.message }); }
    finally { setBusy(null); list.reload(); }
  };
  const claims = list.items, { totals = [], toReview = 0 } = list.page ?? {};
  const uid = session?.user?.id;
  const of = (s: string) => totals.filter(t => t.status === s);
  const count = (s: string) => { const n = of(s).reduce((a, t) => a + t.count, 0); return `${n} ${n === 1 ? "claim" : "claims"}`; };
  return (
    <div className="space-y-6">
      <PageHeader title="Expenses" description="Claim what you spent on work, in any currency. Totals are kept apart per currency." actions={<Button onClick={() => setCreating(true)}><Plus /> New claim</Button>} />
      {isApprover && <PageTabs value={view} onChange={setPicked} tabs={[{ value: "review", label: "To review", count: toReview }, { value: "mine", label: "Mine" }, { value: "team", label: isHr ? "Everyone" : "My team" }]} />}
      {list.error ? <div className="surface"><EmptyState icon={Receipt} title="Couldn’t load claims" description={list.error.message} action={<Button variant="outline" onClick={list.reload}>Try again</Button>} /></div>
        : view === "review" ? <Review list={list} onDecided={list.reload} /> : (
          <>
            <StatGrid>
              <Stat label="Waiting for approval" value={<MoneyByCurrency totals={of("SUBMITTED")} />} hint={count("SUBMITTED")} />
              <Stat label="Approved, not paid" value={<MoneyByCurrency totals={of("APPROVED")} />} hint={count("APPROVED")} />
              <Stat label="Paid back" value={<MoneyByCurrency totals={of("REIMBURSED")} />} hint={count("REIMBURSED")} />
            </StatGrid>
            <Panel title={view === "mine" ? "My claims" : isHr ? "Everyone’s claims" : "My team’s claims"}>
              {claims.length === 0 ? <EmptyState icon={Receipt} title="No claims yet" description="Travel, meals, internet and other things you paid for at work." action={<Button variant="outline" onClick={() => setCreating(true)}>New claim</Button>} /> : (
                <ul className="divide-y">
                  {claims.map(c => (
                    <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-[13px]">
                      {view === "team" && <PersonAvatar name={c.user.name} image={c.user.image} size="sm" />}
                      <div className="min-w-0 flex-1 basis-56">
                        <p className="font-medium">{c.title}</p>
                        <p className="text-[12.5px] text-muted-foreground">{view === "team" && `${c.user.name}, `}{sentence(c.category)}, {day(c.spentOn)}{c.receiptId && <> · <a href={`/api/documents/${c.receiptId}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">Receipt</a></>}</p>
                        {c.decisionNote && <p className="mt-0.5 text-[12.5px] text-muted-foreground">{c.approver?.name ?? "Approver"}: {c.decisionNote}</p>}
                      </div>
                      <span className="font-medium tabular-nums">{money(c.amount, c.currency)}</span>
                      <StatusPill status={c.status} label={LABEL[c.status]} />
                      {c.status === "SUBMITTED" && c.userId === uid && <Button size="sm" variant="ghost" disabled={busy === c.id} onClick={() => setAsking({ claim: c, action: "cancel" })}>Cancel claim</Button>}
                      {c.status === "APPROVED" && isHr && c.userId !== uid && <Button size="sm" variant="outline" disabled={busy === c.id} onClick={() => setAsking({ claim: c, action: "reimburse" })}>Mark as paid</Button>}
                    </li>
                  ))}
                </ul>
              )}
              <ShowMore list={list} label="Show older claims" />
            </Panel>
          </>
        )}
      {creating && <NewClaim onClose={() => setCreating(false)} onSaved={() => { setCreating(false); if (view === "mine") list.reload(); else setPicked("mine"); }} />}
      {asking?.action === "cancel" && <Confirm destructive title="Cancel this claim?" body={`${asking.claim.title} won’t be approved or paid. You would have to send it again.`} action="Cancel claim" onClose={() => setAsking(null)} onConfirm={() => act(asking.claim, "cancel")} />}
      {asking?.action === "reimburse" && <Confirm title="Paid outside payroll?" body={`This records that you paid ${asking.claim.user.name} ${money(asking.claim.amount, asking.claim.currency)} yourself. DeltaPro doesn’t send money, and payroll won’t pay this claim again.`} action="Mark as paid" onClose={() => setAsking(null)} onConfirm={() => act(asking.claim, "reimburse")} />}
    </div>
  );
}

export default function ExpensesPage() {
  return <React.Suspense fallback={<PageSkeleton />}><ExpensesScreen /></React.Suspense>;
}
