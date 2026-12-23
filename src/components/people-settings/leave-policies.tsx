"use client";

import * as React from "react";
import { CalendarOff, Globe2, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Callout, EmptyState, FieldLabel, PageSkeleton, Panel, Tag } from "@/components/page";
import { ApiError, api, useApi } from "@/components/use-api";
import { useRegion } from "@/components/region";
import { useToast } from "@/hooks/use-toast";
import { ConfirmDialog, FormError, LoadError, messageOf } from "./parts";
import { CountryField } from "./region-fields";

type Policy = { id: string; country: string; code: string; name: string; days: number; paid: boolean; carryOverDays: number; active: boolean };
type Shortfall = { userId: string; name: string; leave: string; used: number; total: number };
/** A rule being edited, a new kind of leave, or a country's own rule for an existing kind. */
type Editing = { policy: Policy } | { kind: Policy } | "new";

const shortfallOf = (e: unknown) => (e instanceof ApiError && e.status === 409 ? (e.details?.shortfall as Shortfall[] | undefined) : undefined);

/** Shown before balances go below zero, so it never happens unnoticed. */
function ShortfallConfirm({ people, onConfirm, onClose }: { people: Shortfall[]; onConfirm: () => Promise<void>; onClose: () => void }) {
  const { number } = useRegion();
  return (
    <ConfirmDialog title="Some balances would go below zero" action="Change it anyway" onConfirm={onConfirm} onClose={onClose}>
      These people have already used more than the new allowance. Leave they have taken stays approved, and they can’t book more of it this year.
      <ul className="mt-3 max-h-48 divide-y overflow-y-auto rounded-md border text-foreground">
        {people.map(p => <li key={`${p.userId}${p.leave}${p.total}${p.used}`} className="flex justify-between gap-3 px-3 py-2 text-[13px]"><span className="min-w-0 truncate">{p.name}</span><span className="shrink-0 text-muted-foreground">{p.leave}: used {number(p.used)} of {number(p.total)}</span></li>)}
      </ul>
    </ConfirmDialog>
  );
}

function PolicyDialog({ editing, onClose, onSaved }: { editing: Editing; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const { country } = useRegion();
  const policy = editing !== "new" && "policy" in editing ? editing.policy : null;
  const kind = editing !== "new" && "kind" in editing ? editing.kind : null;
  const from = policy ?? kind;
  const [f, setF] = React.useState({ name: from?.name ?? "", country: policy?.country ?? "", days: String(from?.days ?? ""), carryOverDays: String(from?.carryOverDays ?? 0), paid: from?.paid ?? true, active: policy?.active ?? true });
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [short, setShort] = React.useState<Shortfall[] | null>(null);

  const send = async (allowNegative: boolean) => {
    const rule = { name: f.name, days: f.paid ? Number(f.days) : 0, carryOverDays: f.paid ? Number(f.carryOverDays) : 0, paid: f.paid, active: f.active, allowNegative };
    await (policy
      ? api(`/api/leave-policies/${policy.id}`, { method: "PUT", json: rule })
      : api("/api/leave-policies", { method: "POST", json: { ...rule, country: f.country, code: kind?.code } }));
    toast({ title: "Leave policy saved", description: "Balances are up to date." });
    onSaved();
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await send(false);
    } catch (err) {
      const people = shortfallOf(err);
      if (people) setShort(people);
      else setError(messageOf(err));
      setSaving(false);
    }
  };
  const title = policy ? `Edit ${policy.name}${policy.country ? ` for ${country(policy.country)}` : ""}` : kind ? `${kind.name}: add a country rule` : "Add a kind of leave";
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <form onSubmit={submit} className="min-w-0 space-y-4">
          <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{policy ? "Saving updates this year’s balances for everyone it covers." : kind ? "People in this country get this rule instead of the one for everyone." : "Everyone it covers gets a balance for this year."}</DialogDescription></DialogHeader>
          {!policy && <CountryField id="lp-country" label={kind ? "Country" : "Who gets it"} everyone={kind ? undefined : "Everyone"} value={f.country} onChange={v => setF({ ...f, country: v })} />}
          <div className="space-y-1.5"><FieldLabel htmlFor="lp-name">Name</FieldLabel><Input id="lp-name" required maxLength={60} placeholder="Parental leave" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></div>
          <label className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5 text-[13px]"><span>Paid<span className="block text-[12px] text-muted-foreground">Unpaid leave has no limit, and payroll can deduct it.</span></span><Switch checked={f.paid} onCheckedChange={v => setF({ ...f, paid: v })} /></label>
          {f.paid && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5"><FieldLabel htmlFor="lp-days">Days a year</FieldLabel><Input id="lp-days" type="number" inputMode="decimal" required min={0} max={366} step={0.5} value={f.days} onChange={e => setF({ ...f, days: e.target.value })} /></div>
              <div className="space-y-1.5"><FieldLabel htmlFor="lp-carry">Carry over, at most</FieldLabel><Input id="lp-carry" type="number" inputMode="decimal" required min={0} max={366} step={0.5} value={f.carryOverDays} onChange={e => setF({ ...f, carryOverDays: e.target.value })} /></div>
              <p className="col-span-2 text-[12px] text-muted-foreground">Unused days from last year are added up to the carry-over limit.</p>
            </div>
          )}
          <label className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5 text-[13px]"><span>Available to request<span className="block text-[12px] text-muted-foreground">Turn off to stop new requests. Past leave stays on record.</span></span><Switch checked={f.active} onCheckedChange={v => setF({ ...f, active: v })} /></label>
          <FormError>{error}</FormError>
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} Save policy</Button></DialogFooter>
        </form>
        {short && <ShortfallConfirm people={short} onClose={() => setShort(null)} onConfirm={() => send(true)} />}
      </DialogContent>
    </Dialog>
  );
}

function DeletePolicy({ policy, onClose, onDeleted }: { policy: Policy; onClose: () => void; onDeleted: () => void }) {
  const { toast } = useToast();
  const { country } = useRegion();
  const [short, setShort] = React.useState<Shortfall[] | null>(null);
  const send = async (allowNegative: boolean) => {
    try {
      await api(`/api/leave-policies/${policy.id}${allowNegative ? "?allowNegative=1" : ""}`, { method: "DELETE" });
    } catch (e) {
      const people = shortfallOf(e);
      if (!people) throw e;
      return setShort(people);
    }
    toast({ title: "Leave policy deleted" });
    onDeleted();
  };
  if (short) return <ShortfallConfirm people={short} onClose={onClose} onConfirm={() => send(true)} />;
  return (
    <ConfirmDialog title={policy.country ? `Delete the ${country(policy.country)} rule for ${policy.name}?` : `Delete ${policy.name}?`} action="Delete policy" onClose={onClose} onConfirm={() => send(false)}>
      {policy.country ? "People there go back to the rule for everyone, if there is one, and their balances change to match." : "Nobody can request it and unused balances disappear. If people have already requested it, turn it off instead."}
    </ConfirmDialog>
  );
}

export function LeavePolicies() {
  const { country, number } = useRegion();
  const list = useApi<Policy[]>("/api/leave-policies");
  const [editing, setEditing] = React.useState<Editing | null>(null);
  const [removing, setRemoving] = React.useState<Policy | null>(null);
  if (list.error) return <LoadError title="Couldn’t load leave policies" message={list.error.message} retry={list.reload} />;
  if (!list.data) return <PageSkeleton />;
  const kinds = [...new Set(list.data.map(p => p.code))].map(code => list.data!.filter(p => p.code === code).sort((a, b) => a.country.localeCompare(b.country)));
  const describe = (p: Policy) => (p.paid ? `${number(p.days)} days a year${p.carryOverDays ? `, carry over up to ${number(p.carryOverDays)}` : ", no carry over"}` : "Unpaid, no limit");
  return (
    <div className="space-y-5">
      <Callout title="Check these against local law">The policies you start with are only starting values. Minimum leave differs by country, and often by contract or collective agreement.</Callout>
      <Panel title="Leave policies" description="A country’s own rule replaces the one for everyone." actions={<Button size="sm" onClick={() => setEditing("new")}><Plus /> Add leave</Button>}>
        {kinds.length === 0 ? <EmptyState icon={CalendarOff} title="No leave set up" description="Nobody can request time off until you add at least one kind of leave." /> : (
          <ul className="divide-y">
            {kinds.map(rules => (
              <li key={rules[0].code} className="px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13.5px] font-medium">{rules[0].name}</h3>
                  <Button variant="ghost" size="sm" onClick={() => setEditing({ kind: rules[0] })}><Globe2 /> Add country rule</Button>
                </div>
                <ul className="mt-1 space-y-0.5">
                  {rules.map(p => {
                    const who = p.country ? country(p.country) : "Everyone";
                    return (
                      <li key={p.id} className="flex items-center gap-2 text-[13px]">
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span className="sm:w-40">{who}{p.name !== rules[0].name && <span className="text-muted-foreground"> · {p.name}</span>}</span>
                          <span className="text-muted-foreground">{describe(p)}</span>
                          {!p.active && <Tag>Off</Tag>}
                        </div>
                        <Button variant="ghost" size="icon" aria-label={`Edit ${p.name} for ${who}`} onClick={() => setEditing({ policy: p })}><Pencil /></Button>
                        <Button variant="ghost" size="icon" aria-label={`Delete ${p.name} for ${who}`} onClick={() => setRemoving(p)}><Trash2 /></Button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {editing && <PolicyDialog editing={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
      {removing && <DeletePolicy policy={removing} onClose={() => setRemoving(null)} onDeleted={() => { setRemoving(null); list.reload(); }} />}
    </div>
  );
}
