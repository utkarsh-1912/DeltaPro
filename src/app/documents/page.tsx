"use client";

import * as React from "react";
import { Download, FileText, Loader2, Search, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { Callout, EmptyState, FieldLabel, PageHeader, PageTabs, PersonAvatar, Segmented, Skeleton, StatusPill } from "@/components/page";
import { api, useApi } from "@/components/use-api";
import { useRegion } from "@/components/region";
import { ConfirmDialog, FormError, LoadError, PersonSelect, messageOf, personName, useMe, usePeople, type Employee, type PersonLite } from "@/components/work/shared";

type Doc = {
  id: string; userId: string | null; title: string; category: string; fileName: string; size: number; requiresAck: boolean; expiresAt: string | null; uploadedById: string | null; createdAt: string;
  user: { id: string; name: string | null } | null; acknowledgedAt: string | null; ackCount: number; ackTotal: number | null;
};
type Scope = "company" | "personal" | "people";

const CATEGORIES = [
  { value: "POLICY", label: "Policy" }, { value: "CONTRACT", label: "Contract" }, { value: "ID_PROOF", label: "Proof of identity" }, { value: "CERTIFICATE", label: "Certificate" },
  { value: "RECEIPT", label: "Receipt" }, { value: "PAYSLIP", label: "Payslip" }, { value: "OTHER", label: "Other" },
];
const categoryLabel = (c: string) => CATEGORIES.find(x => x.value === c)?.label ?? "Other";
const MAX_BYTES = 4 * 1024 * 1024;

function UploadDialog({ scope, person, onClose, onSaved }: { scope: Scope; person: Employee | null; onClose: () => void; onSaved: () => void }) {
  const company = scope === "company";
  const [file, setFile] = React.useState<File | null>(null);
  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState(company ? "POLICY" : "CONTRACT");
  const [expires, setExpires] = React.useState("");
  const [mustAck, setMustAck] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const choose = (f: File | null) => {
    setFile(f);
    setError(f && f.size > MAX_BYTES ? "This file is over 4 MB. Choose a smaller one." : null);
    if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ""));
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setSaving(true);
    setError(null);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("title", title);
      body.append("category", category);
      if (expires) body.append("expiresAt", expires);
      if (company) { body.append("userId", ""); body.append("requiresAck", String(mustAck)); }
      else if (person) body.append("userId", person.id);
      await api("/api/documents", { method: "POST", body });
      onSaved();
    } catch (err) { setError(messageOf(err)); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{company ? "Publish a company document" : person ? `Add a document for ${personName(person)}` : "Add a document"}</DialogTitle>
            <DialogDescription>{company ? "Everyone in the organization can open it." : `Only ${person ? "they" : "you"}, ${person ? "their" : "your"} manager and HR can open it.`} PDF, image, Word or text, up to 4 MB.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="dc-file">File</FieldLabel><Input id="dc-file" type="file" required accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx" onChange={e => choose(e.target.files?.[0] ?? null)} /></div>
          <div className="space-y-1.5"><FieldLabel htmlFor="dc-title">Title</FieldLabel><Input id="dc-title" required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} /></div>
          <div className="space-y-1.5"><FieldLabel htmlFor="dc-cat">Category</FieldLabel>
            <Select value={category} onValueChange={setCategory}><SelectTrigger id="dc-cat"><SelectValue /></SelectTrigger><SelectContent>{CATEGORIES.filter(c => company || c.value !== "POLICY").map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent></Select>
          </div>
          <div className="space-y-1.5"><FieldLabel htmlFor="dc-exp">Expires (optional)</FieldLabel><Input id="dc-exp" type="date" value={expires} onChange={e => setExpires(e.target.value)} /><p className="text-[12px] text-muted-foreground">Whoever has to renew it sees it on their home page 30 days before.</p></div>
          {company && <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5"><div><FieldLabel htmlFor="dc-ack">Everyone must confirm they have read it</FieldLabel><p className="text-[12px] text-muted-foreground">They are asked now, and you can see who hasn’t.</p></div><Switch id="dc-ack" checked={mustAck} onCheckedChange={setMustAck} /></div>}
          <FormError message={error} />
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={!file || file.size > MAX_BYTES || !title.trim() || saving}>{saving && <Loader2 className="animate-spin" />} {company ? "Publish document" : "Add document"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AckReport({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const fmt = useRegion();
  const people = useApi<(PersonLite & { acknowledgedAt: string | null })[]>(`/api/documents/${doc.id}/ack`);
  const [tab, setTab] = React.useState<"waiting" | "done">("waiting");
  const waiting = (people.data ?? []).filter(p => !p.acknowledgedAt), done = (people.data ?? []).filter(p => p.acknowledgedAt);
  const shown = tab === "waiting" ? waiting : done;
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Who has read “{doc.title}”</DialogTitle><DialogDescription>Everyone who is active today, including people who joined after it was published.</DialogDescription></DialogHeader>
        {people.error ? <FormError message={people.error.message} /> : !people.data ? <Skeleton className="h-40" /> : (
          <>
            <PageTabs value={tab} onChange={setTab} tabs={[{ value: "waiting", label: "Not yet", count: waiting.length }, { value: "done", label: "Confirmed", count: done.length }]} />
            {shown.length === 0 ? <p className="py-6 text-center text-[13px] text-muted-foreground">{tab === "waiting" ? "Everyone has confirmed." : "Nobody has confirmed yet."}</p> : (
              <ul className="max-h-[50vh] divide-y overflow-y-auto">
                {shown.map(p => <li key={p.id} className="flex items-center gap-3 py-2 text-[13px]"><PersonAvatar name={personName(p)} size="sm" /><span className="min-w-0 flex-1 truncate">{personName(p)}</span>{p.acknowledgedAt && <span className="text-[12px] text-muted-foreground">{fmt.moment(p.acknowledgedAt)}</span>}</li>)}
              </ul>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Confirming is only offered with the document in reach, and says what is being confirmed. */
function ConfirmRead({ doc, onClose, onSaved }: { doc: Doc; onClose: () => void; onSaved: () => void }) {
  const [checked, setChecked] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const save = async () => {
    setSaving(true);
    setError(null);
    try { await api(`/api/documents/${doc.id}/ack`, { method: "POST" }); onSaved(); }
    catch (e) { setError(messageOf(e)); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Confirm you have read “{doc.title}”</DialogTitle><DialogDescription>Your name and the time are recorded for HR.</DialogDescription></DialogHeader>
        <Button asChild variant="outline" className="justify-self-start"><a href={`/api/documents/${doc.id}`} target="_blank" rel="noreferrer"><FileText /> Open the document</a></Button>
        <label className="flex items-start gap-2.5 text-[13px]"><Checkbox className="mt-0.5" checked={checked} onCheckedChange={v => setChecked(v === true)} /> I have read this document.</label>
        <FormError message={error} />
        <DialogFooter><Button variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button disabled={!checked || saving} onClick={save}>{saving && <Loader2 className="animate-spin" />} Confirm</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function DocumentsPage() {
  const me = useMe();
  const fmt = useRegion();
  const { toast } = useToast();
  const people = usePeople(me.isManager);
  const [scope, setScope] = React.useState<Scope>("company");
  const [personId, setPersonId] = React.useState<string | null>(null);
  const [category, setCategory] = React.useState("ALL");
  const [q, setQ] = React.useState("");
  const [dialog, setDialog] = React.useState<{ kind: "upload" } | { kind: "report" | "read" | "delete"; doc: Doc } | null>(null);
  const list = useApi<Doc[]>(scope === "people" ? (personId ? `/api/documents?scope=personal&userId=${personId}` : null) : `/api/documents?scope=${scope}`);
  const size = (b: number) => (b >= 1024 * 1024 ? `${fmt.number(b / 1024 / 1024, 1)} MB` : `${fmt.number(Math.max(1, Math.round(b / 1024)))} KB`);

  // HR can open anyone's documents; a manager their reports'. The server checks the same.
  const others = (people.data ?? []).filter(p => p.id !== me.id && (me.isHr || p.managerId === me.id));
  const person = others.find(p => p.id === personId) ?? null;
  const rows = scope === "people" && !personId ? [] : list.data ?? [];
  const waiting = scope === "company" ? rows.filter(d => d.requiresAck && !d.acknowledgedAt) : [];
  const words = q.trim().toLowerCase();
  const shown = rows
    .filter(d => (category === "ALL" || d.category === category) && (!words || `${d.title} ${d.fileName}`.toLowerCase().includes(words)))
    .sort((a, b) => Number(waiting.includes(b)) - Number(waiting.includes(a)));
  const used = CATEGORIES.filter(c => rows.some(d => d.category === c.value));
  const canAdd = scope === "company" ? me.isHr : scope === "personal" || (me.isHr && !!person);
  const pick = (s: Scope) => { setScope(s); setCategory("ALL"); setQ(""); };
  const add = canAdd && <Button onClick={() => setDialog({ kind: "upload" })}><Upload /> {scope === "company" ? "Publish document" : "Add document"}</Button>;

  return (
    <div className="space-y-5">
      <PageHeader title="Documents" description="Company policies, and each person’s contracts, certificates and proof of identity." actions={add} />
      <Segmented value={scope} onChange={pick} options={[{ value: "company", label: "Company" }, { value: "personal", label: "Mine" }, ...(others.length ? [{ value: "people" as Scope, label: me.isHr ? "By person" : "My reports" }] : [])]} />
      {waiting.length > 0 && <Callout tone="warn" title={waiting.length === 1 ? "One document needs you to confirm you have read it" : `${waiting.length} documents need you to confirm you have read them`}>They are listed first.</Callout>}
      {scope === "people" && <div className="max-w-xs space-y-1.5"><FieldLabel htmlFor="dc-person">Person</FieldLabel><PersonSelect id="dc-person" value={personId} people={others} onChange={setPersonId} /></div>}
      {list.error ? <LoadError error={list.error} what="documents" onRetry={list.reload} /> : list.loading ? <Skeleton className="h-72" /> : (
        <div className="surface overflow-hidden">
          {rows.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
              <div className="relative w-full sm:w-60"><Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" /><Input aria-label="Search documents" className="pl-8" placeholder="Search documents" value={q} onChange={e => setQ(e.target.value)} /></div>
              <Select value={category} onValueChange={setCategory}><SelectTrigger aria-label="Category" className="w-44"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ALL">All categories</SelectItem>{used.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent></Select>
            </div>
          )}
          {shown.length === 0 ? (
            <EmptyState icon={FileText}
              title={scope === "people" && !personId ? "Choose a person" : rows.length ? "No documents match" : "No documents yet"}
              description={scope === "people" && !personId ? "Their personal documents appear here." : rows.length ? "Try another word or category." : scope === "company" ? (me.isHr ? "Publish a handbook or policy for everyone." : "HR publishes handbooks and policies here.") : "Contracts, certificates and proof of identity are kept here."}
              action={rows.length ? undefined : add || undefined} />
          ) : (
            <table className="w-full text-[13px]">
              <thead className="border-b bg-muted/40"><tr><th className="table-head">Document</th><th className="table-head hidden sm:table-cell">Category</th><th className="table-head hidden md:table-cell">Added</th>{scope === "company" && <th className="table-head">Read</th>}<th className="table-head w-24"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {shown.map(d => (
                  <tr key={d.id} className="table-row">
                    <td className="table-cell"><a href={`/api/documents/${d.id}`} target="_blank" rel="noreferrer" className="break-words font-medium hover:underline">{d.title}</a><p className="break-all text-[12px] text-muted-foreground">{d.fileName}, {size(d.size)}</p>{d.expiresAt && <p className={d.expiresAt.slice(0, 10) < fmt.today() ? "text-[12px] text-destructive" : "text-[12px] text-muted-foreground"}>{d.expiresAt.slice(0, 10) < fmt.today() ? "Expired" : "Expires"} {fmt.day(d.expiresAt.slice(0, 10))}</p>}</td>
                    <td className="table-cell hidden sm:table-cell">{categoryLabel(d.category)}</td>
                    <td className="table-cell hidden whitespace-nowrap text-muted-foreground md:table-cell">{fmt.moment(d.createdAt, "date")}</td>
                    {scope === "company" && (
                      <td className="table-cell">
                        {!d.requiresAck ? <span className="text-muted-foreground">Not needed</span> : (
                          <div className="flex flex-col items-start gap-1.5">
                            {d.acknowledgedAt ? <StatusPill status="DONE" label="You confirmed" /> : <Button size="sm" onClick={() => setDialog({ kind: "read", doc: d })}>Confirm you’ve read it</Button>}
                            {me.isHr && <button type="button" onClick={() => setDialog({ kind: "report", doc: d })} className="rounded text-[12.5px] text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">See who has and hasn’t</button>}
                          </div>
                        )}
                      </td>
                    )}
                    <td className="table-cell">
                      <div className="flex justify-end gap-0.5">
                        <Button asChild variant="ghost" size="icon" className="h-7 w-7"><a href={`/api/documents/${d.id}?download=1`} aria-label={`Download ${d.title}`}><Download className="h-3.5 w-3.5" /></a></Button>
                        {(me.isHr || d.uploadedById === me.id) && <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Delete ${d.title}`} onClick={() => setDialog({ kind: "delete", doc: d })}><Trash2 className="h-3.5 w-3.5" /></Button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {dialog?.kind === "upload" && <UploadDialog scope={scope} person={person} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); toast({ title: scope === "company" ? "Document published" : "Document added" }); list.reload(); }} />}
      {dialog?.kind === "report" && <AckReport doc={dialog.doc} onClose={() => setDialog(null)} />}
      {dialog?.kind === "read" && <ConfirmRead doc={dialog.doc} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); toast({ title: "Recorded that you have read it" }); list.reload(); }} />}
      {dialog?.kind === "delete" && <ConfirmDialog title={`Delete “${dialog.doc.title}”?`} description={dialog.doc.requiresAck ? "The file and the record of who has read it are removed for good." : "The file is removed for good."} action="Delete document" onClose={() => setDialog(null)} onConfirm={async () => { await api(`/api/documents/${dialog.doc.id}`, { method: "DELETE" }); list.reload(); }} />}
    </div>
  );
}
