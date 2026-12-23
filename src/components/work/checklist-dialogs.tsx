"use client";

import * as React from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FieldLabel, Segmented } from "@/components/page";
import { api } from "@/components/use-api";
import { useRegion } from "@/components/region";
import { FormError, PersonSelect, messageOf, type Employee } from "@/components/work/shared";

export type Kind = "ONBOARDING" | "OFFBOARDING";
export type Owner = "HR" | "MANAGER" | "EMPLOYEE" | "IT";
export type TemplateItem = { title: string; owner: Owner; dueOffsetDays: number };
export type Template = { id: string; name: string; kind: Kind; items: TemplateItem[] };
export type Templates = { templates: Template[]; defaults: Record<Kind, TemplateItem[]> };

const OWNERS: { value: Owner; label: string; hint: string }[] = [
  { value: "HR", label: "HR", hint: "whoever starts the checklist" }, { value: "MANAGER", label: "Manager", hint: "the person’s manager" },
  { value: "EMPLOYEE", label: "The person", hint: "who is joining or leaving" }, { value: "IT", label: "IT", hint: "an admin" },
];
export const ownerLabel = (o: string) => OWNERS.find(x => x.value === o)?.label ?? o;
const KINDS = [{ value: "ONBOARDING" as Kind, label: "Joining" }, { value: "OFFBOARDING" as Kind, label: "Leaving" }];

export function StartDialog({ people, templates, onClose, onSaved }: { people: Employee[]; templates: Templates; onClose: () => void; onSaved: () => void }) {
  const fmt = useRegion();
  const [f, setF] = React.useState({ userId: null as string | null, kind: "ONBOARDING" as Kind, templateId: "default", startDate: fmt.today() });
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try { await api("/api/onboarding/checklists", { method: "POST", json: { ...f, templateId: f.templateId === "default" ? null : f.templateId } }); onSaved(); }
    catch (err) { setError(messageOf(err)); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader><DialogTitle>Start a checklist</DialogTitle><DialogDescription>Each task goes to a person with a due date, and they are told about it.{f.kind === "OFFBOARDING" && " Anything the person has borrowed is added as something to return."}</DialogDescription></DialogHeader>
          <Segmented value={f.kind} onChange={kind => setF({ ...f, kind, templateId: "default" })} options={KINDS} />
          <div className="space-y-1.5"><FieldLabel htmlFor="ob-who">Person</FieldLabel><PersonSelect id="ob-who" value={f.userId} people={people} onChange={userId => setF({ ...f, userId })} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><FieldLabel htmlFor="ob-tpl">Template</FieldLabel>
              <Select value={f.templateId} onValueChange={templateId => setF({ ...f, templateId })}><SelectTrigger id="ob-tpl"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="default">Standard ({templates.defaults[f.kind].length} tasks)</SelectItem>{templates.templates.filter(t => t.kind === f.kind).map(t => <SelectItem key={t.id} value={t.id}>{t.name} ({t.items.length} tasks)</SelectItem>)}</SelectContent></Select>
            </div>
            <div className="space-y-1.5"><FieldLabel htmlFor="ob-day">{f.kind === "ONBOARDING" ? "First day" : "Last day"}</FieldLabel><Input id="ob-day" type="date" required value={f.startDate} onChange={e => setF({ ...f, startDate: e.target.value })} /></div>
          </div>
          <FormError message={error} />
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={!f.userId || saving}>{saving && <Loader2 className="animate-spin" />} Start checklist</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Creates or edits a template. New ones start from the standard list for that kind. */
export function TemplateDialog({ template, defaults, onClose, onSaved }: { template: Template | null; defaults: Templates["defaults"]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = React.useState(template?.name ?? "");
  const [kind, setKind] = React.useState<Kind>(template?.kind ?? "ONBOARDING");
  // Days are kept as typed, so a minus sign can be entered before its number.
  const rowsOf = (items: TemplateItem[]) => items.map(i => ({ key: Math.random().toString(36).slice(2), title: i.title, owner: i.owner, days: String(i.dueOffsetDays) }));
  const [items, setItems] = React.useState(() => rowsOf(template?.items ?? defaults.ONBOARDING));
  const [touched, setTouched] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const change = (key: string, patch: Partial<(typeof items)[number]>) => { setTouched(true); setItems(all => all.map(i => (i.key === key ? { ...i, ...patch } : i))); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api("/api/onboarding/templates", { method: "POST", json: { id: template?.id, name: name.trim(), kind, items: items.map(i => ({ title: i.title.trim(), owner: i.owner, dueOffsetDays: Number(i.days) })) } });
      onSaved();
    } catch (err) { setError(messageOf(err)); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader><DialogTitle>{template ? `Edit ${template.name}` : "New template"}</DialogTitle><DialogDescription>Changes apply to checklists started from now on. Days count from the first or last day: -3 is three days before it.</DialogDescription></DialogHeader>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1 space-y-1.5"><FieldLabel htmlFor="tp-name">Name</FieldLabel><Input id="tp-name" required maxLength={100} value={name} onChange={e => setName(e.target.value)} placeholder="Warehouse team, joining" /></div>
            <Segmented value={kind} onChange={k => { setKind(k); if (!template && !touched) setItems(rowsOf(defaults[k])); }} options={KINDS} />
          </div>
          <ul className="space-y-2">
            {items.map((i, n) => (
              <li key={i.key} className="grid grid-cols-[1fr_auto] gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_140px_84px_auto] sm:border-0 sm:p-0">
                <Input required aria-label={`Task ${n + 1}`} maxLength={200} value={i.title} onChange={e => change(i.key, { title: e.target.value })} placeholder="What needs doing" />
                <Button type="button" variant="ghost" size="icon" className="sm:order-last" aria-label={`Remove task ${n + 1}`} disabled={items.length === 1} onClick={() => { setTouched(true); setItems(items.filter(x => x.key !== i.key)); }}><Trash2 className="h-3.5 w-3.5" /></Button>
                <Select value={i.owner} onValueChange={v => change(i.key, { owner: v as Owner })}><SelectTrigger aria-label={`Who does task ${n + 1}`}><SelectValue /></SelectTrigger><SelectContent>{OWNERS.map(o => <SelectItem key={o.value} value={o.value}>{o.label}, {o.hint}</SelectItem>)}</SelectContent></Select>
                <Input required type="number" step={1} min={-90} max={180} aria-label={`Days for task ${n + 1}`} value={i.days} onChange={e => change(i.key, { days: e.target.value })} />
              </li>
            ))}
          </ul>
          {items.length < 50 && <Button type="button" variant="outline" size="sm" onClick={() => { setTouched(true); setItems([...items, ...rowsOf([{ title: "", owner: "HR", dueOffsetDays: 0 }])]); }}><Plus /> Add task</Button>}
          <FormError message={error} />
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || !name.trim()}>{saving && <Loader2 className="animate-spin" />} Save template</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ReassignDialog({ task, people, onClose, onSaved }: { task: { id: string; title: string; assigneeId: string | null }; people: Employee[]; onClose: () => void; onSaved: () => void }) {
  const [who, setWho] = React.useState(task.assigneeId);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const save = async () => {
    setSaving(true);
    setError(null);
    try { await api(`/api/onboarding/tasks/${task.id}`, { method: "PATCH", json: { assigneeId: who } }); onSaved(); }
    catch (e) { setError(messageOf(e)); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>Give this task to someone else</DialogTitle><DialogDescription>{task.title}</DialogDescription></DialogHeader>
        <div className="space-y-1.5"><FieldLabel htmlFor="ra-who">Person</FieldLabel><PersonSelect id="ra-who" value={who} people={people} onChange={setWho} /></div>
        <FormError message={error} />
        <DialogFooter><Button variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button disabled={saving || !who || who === task.assigneeId} onClick={save}>{saving && <Loader2 className="animate-spin" />} Reassign task</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
