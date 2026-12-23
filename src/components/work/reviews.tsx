"use client";

import * as React from "react";
import { ClipboardList, Loader2, Plus, Rocket, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, FieldLabel, Panel, PersonAvatar, Skeleton, StatusPill } from "@/components/page";
import { api, useApi } from "@/components/use-api";
import { useRegion } from "@/components/region";
import { ConfirmDialog, FormError, LoadError, PersonSelect, messageOf, personName, useMe, type Employee, type PersonLite } from "@/components/work/shared";
import { Choice } from "@/components/work/tasks";
import { cn } from "@/lib/utils";

type ReviewKind = "SELF" | "MANAGER" | "PEER";
type Question = { id: string; text: string };
export type Cycle = { id: string; name: string; startDate: string; endDate: string; status: "DRAFT" | "ACTIVE" | "CLOSED"; includeSelf: boolean; includeManager: boolean; includePeer: boolean; _count: { reviews: number } };
type Review = {
  id: string; kind: ReviewKind; status: "PENDING" | "SUBMITTED"; rating: number | null; answers: Record<string, string> | null; summary: string | null; submittedAt: string | null;
  revieweeId: string; reviewerId: string; reviewee: PersonLite; reviewer: PersonLite; cycle: { id: string; name: string; status: string; questions: Question[]; endDate: string };
};
const KIND: Record<ReviewKind, string> = { SELF: "Self review", MANAGER: "Manager review", PEER: "Peer review" };
const RATINGS = ["Well below what the role needs", "Below what the role needs", "Meets what the role needs", "Above what the role needs", "Well above what the role needs"];
/** Who can read a review, in the words the writer sees. Matches the rules in the performance service. */
const READERS: Record<ReviewKind, string> = {
  SELF: "Your manager and HR can read it, and so can you.",
  MANAGER: "It is shared with the person as soon as you submit it. HR can read it too.",
  PEER: "It isn’t shown to the person. Their manager and HR can read it.",
};

function WriteDialog({ review, onClose, onSaved }: { review: Review; onClose: () => void; onSaved: () => void }) {
  const [rating, setRating] = React.useState(0);
  const [answers, setAnswers] = React.useState<Record<string, string>>({});
  const [summary, setSummary] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [leaving, setLeaving] = React.useState(false);
  const started = rating > 0 || !!summary.trim() || Object.values(answers).some(a => a.trim());
  const close = () => { if (!saving) { if (started) setLeaving(true); else onClose(); } };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try { await api(`/api/performance/reviews/${review.id}`, { method: "POST", json: { rating, answers, summary: summary.trim() || null } }); onSaved(); }
    catch (err) { setError(messageOf(err)); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={o => !o && close()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={save} className="space-y-5">
          <DialogHeader><DialogTitle>{review.kind === "SELF" ? "Your self review" : `${KIND[review.kind]} of ${personName(review.reviewee)}`}</DialogTitle><DialogDescription>{review.cycle.name}. {READERS[review.kind]} It can’t be changed after you submit it.</DialogDescription></DialogHeader>
          {review.cycle.questions.map(q => <div key={q.id} className="space-y-1.5"><FieldLabel htmlFor={`rv-${q.id}`}>{q.text}</FieldLabel><Textarea id={`rv-${q.id}`} rows={4} maxLength={5000} value={answers[q.id] ?? ""} onChange={e => setAnswers({ ...answers, [q.id]: e.target.value })} /></div>)}
          <div className="space-y-1.5"><FieldLabel htmlFor="rv-sum">Summary (optional)</FieldLabel><Textarea id="rv-sum" rows={2} maxLength={2000} value={summary} onChange={e => setSummary(e.target.value)} /></div>
          <fieldset><legend className="mb-1.5 text-[12.5px] font-medium">Overall rating</legend>
            <div className="space-y-1">{RATINGS.map((label, i) => (
              <label key={label} className={cn("flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-[13px] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring", rating === i + 1 && "border-primary bg-accent")}>
                <input type="radio" name="rating" required className="accent-primary" checked={rating === i + 1} onChange={() => setRating(i + 1)} /><span className="tabular font-medium">{i + 1}</span>{label}
              </label>
            ))}</div>
          </fieldset>
          <FormError message={error} />
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={close}>Cancel</Button><Button type="submit" disabled={!rating || saving}>{saving && <Loader2 className="animate-spin" />} Submit review</Button></DialogFooter>
        </form>
        {leaving && <ConfirmDialog title="Close without submitting?" description="What you have written for this review isn’t saved and will be lost." action="Discard review" onConfirm={onClose} onClose={() => setLeaving(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function ReadDialog({ review, onClose }: { review: Review; onClose: () => void }) {
  const fmt = useRegion();
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{KIND[review.kind]} of {personName(review.reviewee)}</DialogTitle><DialogDescription>{review.cycle.name}. Written by {personName(review.reviewer)}{review.submittedAt && ` on ${fmt.moment(review.submittedAt, "date")}`}.</DialogDescription></DialogHeader>
        {review.rating && <p className="flex items-center gap-2 text-[13.5px]"><Star className="h-4 w-4 text-primary" aria-hidden /><span className="font-medium">{review.rating} of 5</span><span className="text-muted-foreground">{RATINGS[review.rating - 1]}</span></p>}
        {review.summary && <p className="whitespace-pre-wrap break-words text-[13.5px]">{review.summary}</p>}
        <dl className="space-y-4">{review.cycle.questions.map(q => <div key={q.id}><dt className="text-[12.5px] font-medium">{q.text}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-[13.5px] text-muted-foreground">{review.answers?.[q.id]?.trim() || "No answer."}</dd></div>)}</dl>
      </DialogContent>
    </Dialog>
  );
}

function PeerDialog({ cycles, people, onClose, onSaved }: { cycles: Cycle[]; people: Employee[]; onClose: () => void; onSaved: () => void }) {
  const me = useMe();
  const subjects = people.filter(p => p.id === me.id || me.isHr || (me.role === "PM" && p.managerId === me.id));
  const [f, setF] = React.useState({ cycleId: cycles[0].id, revieweeId: me.id, reviewerId: null as string | null });
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try { await api("/api/performance/reviews", { method: "POST", json: f }); onSaved(); }
    catch (err) { setError(messageOf(err)); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader><DialogTitle>Ask for a peer review</DialogTitle><DialogDescription>The colleague is told now. What they write goes to the person’s manager and HR, not to the person.</DialogDescription></DialogHeader>
          {cycles.length > 1 && <div className="space-y-1.5"><FieldLabel htmlFor="pr-cycle">Review cycle</FieldLabel><Choice id="pr-cycle" value={f.cycleId} options={cycles.map(c => ({ value: c.id, label: c.name }))} onChange={cycleId => setF({ ...f, cycleId })} /></div>}
          {subjects.length > 1 && <div className="space-y-1.5"><FieldLabel htmlFor="pr-about">About</FieldLabel><PersonSelect id="pr-about" value={f.revieweeId} people={subjects} onChange={id => id && setF({ ...f, revieweeId: id, reviewerId: f.reviewerId === id ? null : f.reviewerId })} /></div>}
          <div className="space-y-1.5"><FieldLabel htmlFor="pr-from">Ask</FieldLabel><PersonSelect id="pr-from" value={f.reviewerId} people={people.filter(p => p.id !== f.revieweeId)} onChange={reviewerId => setF({ ...f, reviewerId })} placeholder="Choose a colleague" /></div>
          <FormError message={error} />
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={!f.reviewerId || saving}>{saving && <Loader2 className="animate-spin" />} Ask for review</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const ReviewLine = ({ person, title, hint, children }: { person: PersonLite; title: string; hint: string; children: React.ReactNode }) => (
  <li className="flex items-center gap-3 px-4 py-2.5"><PersonAvatar name={personName(person)} image={person.image} size="sm" /><div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium">{title}</p><p className="text-[12px] text-muted-foreground">{hint}</p></div>{children}</li>
);

/** Reviews in one cycle that the server lets this person see: their reports for a manager, everyone for HR. */
function CyclePanel({ cycles, onRead }: { cycles: Cycle[]; onRead: (r: Review) => void }) {
  const me = useMe();
  const [id, setId] = React.useState((cycles.find(c => c.status === "ACTIVE") ?? cycles[0]).id);
  const reviews = useApi<Review[]>(`/api/performance/cycles/${id}`);
  const rows = (reviews.data ?? []).filter(r => r.revieweeId !== me.id);
  const done = rows.filter(r => r.status === "SUBMITTED").length;
  return (
    <Panel title={me.isHr ? "Everyone’s reviews" : "Your team’s reviews"} description={reviews.data ? `${done} of ${rows.length} submitted.` : undefined} actions={<div className="w-48"><Choice label="Review cycle" value={id} options={cycles.map(c => ({ value: c.id, label: c.name }))} onChange={setId} /></div>}>
      {reviews.error ? <div className="p-4"><FormError message={reviews.error.message} /></div> : reviews.loading ? <div className="p-4"><Skeleton className="h-32" /></div> : rows.length === 0 ? <EmptyState icon={ClipboardList} title="No reviews in this cycle" /> : (
        <ul className="max-h-[480px] divide-y overflow-y-auto">{rows.map(r => (
          <ReviewLine key={r.id} person={r.reviewee} title={personName(r.reviewee)} hint={r.kind === "SELF" ? KIND.SELF : `${KIND[r.kind]} by ${personName(r.reviewer)}`}>
            {r.status === "SUBMITTED" ? <Button size="sm" variant="outline" onClick={() => onRead(r)}>Read</Button> : <StatusPill status="PENDING" label="Not submitted" />}
          </ReviewLine>
        ))}</ul>
      )}
    </Panel>
  );
}

export function ReviewsTab({ people }: { people: Employee[] }) {
  const me = useMe();
  const fmt = useRegion();
  const { toast } = useToast();
  const mine = useApi<{ toWrite: Review[]; aboutMe: Review[] }>("/api/performance/reviews");
  const cycles = useApi<Cycle[]>("/api/performance/cycles");
  const [open, setOpen] = React.useState<{ kind: "write" | "read"; review: Review } | { kind: "peer" } | null>(null);
  if (mine.error) return <LoadError error={mine.error} what="your reviews" onRetry={mine.reload} />;
  if (!mine.data) return <Skeleton className="h-72" />;
  const { toWrite, aboutMe } = mine.data;
  const pending = toWrite.filter(r => r.status === "PENDING" && r.cycle.status === "ACTIVE");
  const peerCycles = (cycles.data ?? []).filter(c => c.status === "ACTIVE" && c.includePeer);
  const launched = (cycles.data ?? []).filter(c => c.status !== "DRAFT");
  const hasTeam = me.isHr || people.some(p => p.managerId === me.id);
  return (
    <div className="space-y-4">
      {peerCycles.length > 0 && <div className="flex justify-end"><Button variant="outline" onClick={() => setOpen({ kind: "peer" })}><Plus /> Ask for a peer review</Button></div>}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="For you to write" description={pending.length ? `${pending.length} still to submit.` : "Nothing is waiting for you."}>
          {toWrite.length === 0 ? <EmptyState icon={ClipboardList} title="No reviews to write" description="They appear here when HR launches a review cycle." /> : (
            <ul className="divide-y">{[...toWrite].sort((a, b) => Number(b.status === "PENDING" && b.cycle.status === "ACTIVE") - Number(a.status === "PENDING" && a.cycle.status === "ACTIVE")).map(r => (
              <ReviewLine key={r.id} person={r.reviewee} title={r.kind === "SELF" ? "Your self review" : personName(r.reviewee)} hint={`${r.cycle.name}, ${r.kind === "SELF" ? "" : `${KIND[r.kind].toLowerCase()}, `}ends ${fmt.day(r.cycle.endDate)}`}>
                {r.status === "SUBMITTED" ? <Button size="sm" variant="outline" onClick={() => setOpen({ kind: "read", review: r })}>Read</Button> : r.cycle.status === "ACTIVE" ? <Button size="sm" onClick={() => setOpen({ kind: "write", review: r })}>Write</Button> : <StatusPill status="CLOSED" label="Cycle closed" />}
              </ReviewLine>
            ))}</ul>
          )}
        </Panel>
        <Panel title="About you" description="Your self review and your manager’s, once submitted.">
          {aboutMe.length === 0 ? <EmptyState icon={Star} title="Nothing shared yet" /> : <ul className="divide-y">{aboutMe.map(r => <ReviewLine key={r.id} person={r.reviewer} title={KIND[r.kind]} hint={r.cycle.name}><Button size="sm" variant="outline" onClick={() => setOpen({ kind: "read", review: r })}>Read</Button></ReviewLine>)}</ul>}
        </Panel>
      </div>
      {cycles.error && <LoadError error={cycles.error} what="review cycles" onRetry={cycles.reload} />}
      {hasTeam && launched.length > 0 && <CyclePanel cycles={launched} onRead={review => setOpen({ kind: "read", review })} />}
      {open?.kind === "write" && <WriteDialog review={open.review} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); toast({ title: "Review submitted" }); mine.reload(); }} />}
      {open?.kind === "read" && <ReadDialog review={open.review} onClose={() => setOpen(null)} />}
      {open?.kind === "peer" && <PeerDialog cycles={peerCycles} people={people.filter(p => p.isActive !== false)} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); toast({ title: "Peer review requested" }); mine.reload(); }} />}
    </div>
  );
}

function CycleDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const fmt = useRegion();
  const [f, setF] = React.useState({ name: "", startDate: fmt.today(), endDate: "", includeSelf: true, includeManager: true, includePeer: false });
  const [questions, setQuestions] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const lines = questions.split("\n").map(q => q.trim()).filter(Boolean);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lines.length > 10) return setError("Use up to 10 questions.");
    if (lines.some(q => q.length < 3 || q.length > 300)) return setError("Each question needs 3 to 300 characters.");
    setSaving(true);
    setError(null);
    try { await api("/api/performance/cycles", { method: "POST", json: { ...f, name: f.name.trim(), questions: lines.length ? lines.map((text, i) => ({ id: `q${i + 1}`, text })) : undefined } }); onSaved(); }
    catch (err) { setError(messageOf(err)); setSaving(false); }
  };
  const option = (key: "includeSelf" | "includeManager" | "includePeer", label: string, hint: string) => (
    <div className="flex items-center justify-between gap-4 px-3 py-2.5"><div><FieldLabel htmlFor={`cy-${key}`}>{label}</FieldLabel><p className="text-[12px] text-muted-foreground">{hint}</p></div><Switch id={`cy-${key}`} checked={f[key]} onCheckedChange={v => setF({ ...f, [key]: v })} /></div>
  );
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader><DialogTitle>New review cycle</DialogTitle><DialogDescription>It is saved as a draft. Nobody is told until you launch it.</DialogDescription></DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="cy-name">Name</FieldLabel><Input id="cy-name" required minLength={2} maxLength={100} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="First half 2027" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><FieldLabel htmlFor="cy-a">First day</FieldLabel><Input id="cy-a" type="date" required value={f.startDate} onChange={e => setF({ ...f, startDate: e.target.value })} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="cy-b">Last day</FieldLabel><Input id="cy-b" type="date" required min={f.startDate} value={f.endDate} onChange={e => setF({ ...f, endDate: e.target.value })} /></div>
          </div>
          <div className="divide-y rounded-lg border">{option("includeSelf", "Self reviews", "Everyone writes about their own work.")}{option("includeManager", "Manager reviews", "Managers write about each report.")}{option("includePeer", "Peer reviews", "People can ask colleagues for one.")}</div>
          <div className="space-y-1.5"><FieldLabel htmlFor="cy-q">Questions, one per line (optional)</FieldLabel><Textarea id="cy-q" rows={4} value={questions} onChange={e => setQuestions(e.target.value)} /><p className="text-[12px] text-muted-foreground">Leave empty to ask about achievements, growth and support.</p></div>
          <FormError message={error} />
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || !(f.includeSelf || f.includeManager || f.includePeer)}>{saving && <Loader2 className="animate-spin" />} Save draft</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Launching tells everyone at once, so it is confirmed, but it isn't destructive. */
function LaunchDialog({ cycle, onClose, onSaved }: { cycle: Cycle; onClose: () => void; onSaved: (n: number) => void }) {
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const go = async () => {
    setSaving(true);
    setError(null);
    try { onSaved((await api<{ reviews: number }>(`/api/performance/cycles/${cycle.id}`, { method: "PATCH", json: { action: "launch" } })).reviews); }
    catch (e) { setError(messageOf(e)); setSaving(false); }
  };
  const kinds = [cycle.includeSelf && "a self review", cycle.includeManager && "a manager review"].filter(Boolean).join(" and ");
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Launch {cycle.name}?</DialogTitle><DialogDescription>{kinds ? `Every active person gets ${kinds}, and everyone with something to write is told now.` : "People can start asking colleagues for peer reviews."} A launched cycle can’t go back to a draft.</DialogDescription></DialogHeader>
        <FormError message={error} />
        <DialogFooter><Button variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button disabled={saving} onClick={go}>{saving && <Loader2 className="animate-spin" />} Launch cycle</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CyclesTab() {
  const fmt = useRegion();
  const { toast } = useToast();
  const cycles = useApi<Cycle[]>("/api/performance/cycles");
  const [open, setOpen] = React.useState<{ kind: "new" } | { kind: "launch" | "close"; cycle: Cycle } | null>(null);
  if (cycles.error) return <LoadError error={cycles.error} what="review cycles" onRetry={cycles.reload} />;
  if (!cycles.data) return <Skeleton className="h-64" />;
  const add = <Button onClick={() => setOpen({ kind: "new" })}><Plus /> New review cycle</Button>;
  return (
    <>
      <Panel title="Review cycles" actions={cycles.data.length > 0 && add}>
        {cycles.data.length === 0 ? <EmptyState icon={Rocket} title="No review cycles yet" description="A cycle gives everyone the same questions and the same deadline." action={add} /> : (
          <ul className="divide-y">{cycles.data.map(c => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 basis-48"><p className="text-[13.5px] font-medium">{c.name}</p><p className="text-[12px] text-muted-foreground">{fmt.range(c.startDate, c.endDate)}{c.status !== "DRAFT" && `, ${c._count.reviews} ${c._count.reviews === 1 ? "review" : "reviews"}`}{c.includePeer && ", peers allowed"}</p></div>
              <StatusPill status={c.status} label={c.status === "DRAFT" ? "Draft" : c.status === "ACTIVE" ? "Running" : "Closed"} />
              {c.status === "DRAFT" && <Button size="sm" onClick={() => setOpen({ kind: "launch", cycle: c })}>Launch</Button>}
              {c.status === "ACTIVE" && <Button size="sm" variant="outline" onClick={() => setOpen({ kind: "close", cycle: c })}>Close</Button>}
            </li>
          ))}</ul>
        )}
      </Panel>
      {open?.kind === "new" && <CycleDialog onClose={() => setOpen(null)} onSaved={() => { setOpen(null); cycles.reload(); }} />}
      {open?.kind === "launch" && <LaunchDialog cycle={open.cycle} onClose={() => setOpen(null)} onSaved={n => { setOpen(null); toast({ title: `Cycle launched with ${n} ${n === 1 ? "review" : "reviews"}` }); cycles.reload(); }} />}
      {open?.kind === "close" && <ConfirmDialog title={`Close ${open.cycle.name}?`} description="Reviews that haven’t been submitted can’t be submitted any more, and a closed cycle can’t be reopened. Submitted reviews stay readable." action="Close cycle" onClose={() => setOpen(null)} onConfirm={async () => { await api(`/api/performance/cycles/${open.cycle.id}`, { method: "PATCH", json: { action: "close" } }); cycles.reload(); }} />}
    </>
  );
}
