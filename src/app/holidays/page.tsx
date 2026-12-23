"use client";

import * as React from "react";
import { useSession } from "next-auth/react";
import { CalendarHeart, ClipboardPaste, Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, FieldLabel, PageHeader, PageSkeleton, Panel, Segmented, Tag } from "@/components/page";
import { ConfirmDialog, FormError, LoadError, messageOf } from "@/components/people-settings/parts";
import { CountryField } from "@/components/people-settings/region-fields";
import { useRegion } from "@/components/region";
import { api, useApi } from "@/components/use-api";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

type Holiday = { id: string; date: string; name: string; country: string; optional: boolean };

/** Reads "2027-05-01, Labour Day" lines, with a comma or tab between, and keeps the ones it can't read. */
function readLines(text: string) {
  const good: { date: string; name: string }[] = [], bad: string[] = [];
  for (const line of text.split(/\r?\n/).map(l => l.trim()).filter(Boolean)) {
    const [, date, name] = line.match(/^(\d{4}-\d{2}-\d{2})\s*[,\t]\s*(.+)$/) ?? [];
    const real = date && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
    if (real && name.length <= 100) good.push({ date, name });
    else bad.push(line);
  }
  return { good, bad };
}

const recountNote = (n: number) => (n ? `${n} leave ${n === 1 ? "request was" : "requests were"} counted again.` : undefined);

function HolidayDialog({ paste, onClose, onSaved }: { paste: boolean; onClose: () => void; onSaved: (year: string) => void }) {
  const { toast } = useToast();
  const [f, setF] = React.useState({ date: "", name: "", country: "", optional: false, text: "" });
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const { good, bad } = readLines(f.text);
  const items = paste ? good : [{ date: f.date, name: f.name }];
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { recounted } = await api<{ recounted: number }>("/api/holidays", { method: "POST", json: { holidays: items.map(i => ({ ...i, country: f.country, optional: f.optional })) } });
      toast({ title: items.length === 1 ? "Holiday added" : `${items.length} holidays added`, description: recountNote(recounted) });
      onSaved(items[0].date.slice(0, 4));
    } catch (err) {
      setError(messageOf(err));
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <form onSubmit={submit} className="min-w-0 space-y-4">
          <DialogHeader><DialogTitle>{paste ? "Paste a list of holidays" : "Add a holiday"}</DialogTitle><DialogDescription>A holiday already on the same date for the same people is replaced. Current and future leave on these dates is counted again, and the people it affects are told.</DialogDescription></DialogHeader>
          <CountryField id="h-country" label="Who gets it" everyone="Everyone" value={f.country} onChange={country => setF({ ...f, country })} />
          {paste ? (
            <div className="space-y-1.5">
              <FieldLabel htmlFor="h-text">One holiday per line: date, name</FieldLabel>
              <Textarea id="h-text" rows={8} className="font-mono text-[12.5px]" placeholder={"2027-01-01, New Year’s Day\n2027-05-01, Labour Day"} value={f.text} onChange={e => setF({ ...f, text: e.target.value })} />
              {bad.length > 0 && <p role="status" className="break-words text-[12px] text-warning">Skipping {bad.length} {bad.length === 1 ? "line" : "lines"} without a date like 2027-05-01: {bad.slice(0, 3).map(l => `“${l.slice(0, 40)}”`).join(", ")}</p>}
              {good.length > 200 && <p role="alert" className="text-[12px] text-destructive">Add up to 200 at a time.</p>}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-[150px_1fr]">
              <div className="space-y-1.5"><FieldLabel htmlFor="h-date">Date</FieldLabel><Input id="h-date" type="date" required value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /></div>
              <div className="space-y-1.5"><FieldLabel htmlFor="h-name">Name</FieldLabel><Input id="h-name" required maxLength={100} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></div>
            </div>
          )}
          <label className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5 text-[13px]"><span>Optional<span className="block text-[12px] text-muted-foreground">Listed, but still counted as a working day.</span></span><Switch checked={f.optional} onCheckedChange={optional => setF({ ...f, optional })} /></label>
          <FormError>{error}</FormError>
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || !items.length || items.length > 200}>{saving && <Loader2 className="animate-spin" />} {items.length > 1 ? `Add ${items.length} holidays` : "Add holiday"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function HolidaysPage() {
  const { data: session } = useSession();
  const { toast } = useToast();
  const { country: countryOf, day, today } = useRegion();
  const canEdit = ["ADMIN", "HR"].includes(session?.user?.role ?? "");
  const thisYear = Number(today().slice(0, 4));
  const [year, setYear] = React.useState(String(thisYear));
  const [country, setCountry] = React.useState("");
  const [adding, setAdding] = React.useState<"one" | "paste" | null>(null);
  const [removing, setRemoving] = React.useState<Holiday | null>(null);
  const list = useApi<Holiday[]>(`/api/holidays?year=${year}${country ? `&country=${country}` : ""}`);
  const years = [...new Set([thisYear - 1, thisYear, thisYear + 1, Number(year)])].sort();
  const next = list.data?.find(h => h.date.slice(0, 10) >= today());

  return (
    <div className="space-y-6">
      <PageHeader
        title="Holidays" description="Days people don’t work. They aren’t counted when someone books leave."
        actions={canEdit && <><Button variant="outline" onClick={() => setAdding("paste")}><ClipboardPaste /> Paste a list</Button><Button onClick={() => setAdding("one")}><Plus /> Add holiday</Button></>}
      />
      <div className="flex flex-wrap items-end gap-4">
        <Segmented value={year} onChange={setYear} options={years.map(y => ({ value: String(y), label: String(y) }))} />
        <div className="w-full sm:w-64"><CountryField id="h-filter" label="Show holidays for" everyone="All countries" value={country} onChange={setCountry} /></div>
      </div>
      {list.error ? <LoadError title="Couldn’t load holidays" message={list.error.message} retry={list.reload} /> : !list.data ? <PageSkeleton /> : (
        <Panel title={country ? `${countryOf(country)}, ${year}` : year} description={next ? `Next: ${next.name}, ${day(next.date, "weekday")}` : undefined}>
          {list.data.length === 0 ? <EmptyState icon={CalendarHeart} title="No holidays added" description={canEdit ? "Add your holidays for the year, for everyone or one country at a time." : "HR hasn’t added holidays for this year yet."} /> : (
            <ul className="divide-y">
              {list.data.map(h => (
                <li key={h.id} className={cn("flex items-center gap-3 px-4 py-2.5 text-[13.5px]", h.date.slice(0, 10) < today() && "text-muted-foreground")}>
                  <span className="w-24 shrink-0 text-[13px] tabular-nums">{day(h.date, "weekday")}</span>
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1"><span className="break-words font-medium">{h.name}</span><Tag>{h.country ? countryOf(h.country) : "Everyone"}</Tag>{h.optional && <Tag>Optional</Tag>}</div>
                  {canEdit && <Button variant="ghost" size="icon" aria-label={`Delete ${h.name}`} onClick={() => setRemoving(h)}><Trash2 /></Button>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
      {adding && <HolidayDialog paste={adding === "paste"} onClose={() => setAdding(null)} onSaved={y => { setAdding(null); if (y !== year) setYear(y); else list.reload(); }} />}
      {removing && (
        <ConfirmDialog title={`Delete ${removing.name}?`} action="Delete holiday" onClose={() => setRemoving(null)} onConfirm={async () => { const { recounted } = await api<{ recounted: number }>(`/api/holidays/${removing.id}`, { method: "DELETE" }); toast({ title: "Holiday deleted", description: recountNote(recounted) }); setRemoving(null); list.reload(); }}>
          {day(removing.date, "long")} becomes a normal working day for {removing.country ? `people in ${countryOf(removing.country)}` : "everyone"}. Current and future leave on this date is counted again, so it may use one more day.
        </ConfirmDialog>
      )}
    </div>
  );
}
