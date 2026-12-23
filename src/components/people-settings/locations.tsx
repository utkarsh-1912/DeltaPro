"use client";

import * as React from "react";
import { Loader2, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { EmptyState, FieldLabel, PageSkeleton, Panel } from "@/components/page";
import { api, useApi } from "@/components/use-api";
import { currentPosition } from "@/components/attendance/types";
import { useRegion } from "@/components/region";
import { useToast } from "@/hooks/use-toast";
import { countryInfo } from "@/lib/region";
import { ConfirmDialog, FormError, LoadError, messageOf } from "./parts";
import { CountryField, CurrencyField, TimezoneField, WorkDaysField, weekOrder } from "./region-fields";

export type Location = { id: string; name: string; legalEntity: string | null; country: string; currency: string; timezone: string; workDays: number[]; people: number; officeLat: number | null; officeLng: number | null; allowedRadius: number };

function LocationDialog({ location, onClose, onSaved }: { location?: Location; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [f, setF] = React.useState({ name: location?.name ?? "", legalEntity: location?.legalEntity ?? "", country: location?.country ?? "", currency: location?.currency ?? "", timezone: location?.timezone ?? "", workDays: location?.workDays ?? [], officeLat: String(location?.officeLat ?? ""), officeLng: String(location?.officeLng ?? ""), allowedRadius: String(location?.allowedRadius ?? 500) });
  const [locating, setLocating] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const pick = (country: string) => {
    const c = countryInfo(country);
    if (c) setF(p => ({ ...p, country, currency: c.currency, timezone: c.timezone, workDays: c.workDays }));
  };
  const locate = async () => {
    setLocating(true);
    setError(null);
    try {
      const at = await currentPosition();
      setF(p => ({ ...p, officeLat: at.latitude.toFixed(6), officeLng: at.longitude.toFixed(6) }));
    } catch (err) { setError(messageOf(err)); } finally { setLocating(false); }
  };
  const coordinate = (v: string) => (v.trim() ? Number(v) : null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api(location ? `/api/locations/${location.id}` : "/api/locations", { method: location ? "PUT" : "POST", json: { ...f, legalEntity: f.legalEntity || null, officeLat: coordinate(f.officeLat), officeLng: coordinate(f.officeLng), allowedRadius: Number(f.allowedRadius) } });
      toast({ title: location ? "Location saved" : "Location added" });
      onSaved();
    } catch (err) {
      setError(messageOf(err));
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="min-w-0 space-y-4">
          <DialogHeader><DialogTitle>{location ? `Edit ${location.name}` : "Add a location"}</DialogTitle><DialogDescription>People here follow its country’s holidays and leave, and its time zone and working days.</DialogDescription></DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><FieldLabel htmlFor="loc-name">Name</FieldLabel><Input id="loc-name" required maxLength={100} placeholder="Nairobi office" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="loc-entity">Legal entity (optional)</FieldLabel><Input id="loc-entity" maxLength={200} placeholder="The company that employs people here" value={f.legalEntity} onChange={e => setF({ ...f, legalEntity: e.target.value })} /></div>
          </div>
          <CountryField id="loc-country" value={f.country} onChange={pick} hint={f.country ? undefined : "This fills in the usual currency, time zone and working days."} />
          {f.country && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <CurrencyField id="loc-currency" value={f.currency} onChange={currency => setF(p => ({ ...p, currency }))} />
                <TimezoneField id="loc-tz" value={f.timezone} onChange={timezone => setF(p => ({ ...p, timezone }))} />
              </div>
              <WorkDaysField value={f.workDays} onChange={workDays => setF(p => ({ ...p, workDays }))} />
              <fieldset className="space-y-2">
                <legend className="text-[13px] font-medium">Office position (optional)</legend>
                <p className="text-[12.5px] text-muted-foreground">Used only when attendance checks office clock-ins. Without it, people here are checked against the main office.</p>
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1.5"><FieldLabel htmlFor="loc-lat">Latitude</FieldLabel><Input id="loc-lat" type="number" step="any" min={-90} max={90} value={f.officeLat} onChange={e => setF({ ...f, officeLat: e.target.value })} /></div>
                  <div className="space-y-1.5"><FieldLabel htmlFor="loc-lng">Longitude</FieldLabel><Input id="loc-lng" type="number" step="any" min={-180} max={180} value={f.officeLng} onChange={e => setF({ ...f, officeLng: e.target.value })} /></div>
                  <div className="space-y-1.5"><FieldLabel htmlFor="loc-radius">Radius (m)</FieldLabel><Input id="loc-radius" type="number" required min={10} max={50000} value={f.allowedRadius} onChange={e => setF({ ...f, allowedRadius: e.target.value })} /></div>
                </div>
                <Button type="button" size="sm" variant="outline" disabled={locating} onClick={locate}>{locating ? <Loader2 className="animate-spin" /> : <MapPin />} I’m there now</Button>
              </fieldset>
            </>
          )}
          <FormError>{error}</FormError>
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || !f.country || !f.workDays.length}>{saving && <Loader2 className="animate-spin" />} Save location</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Locations() {
  const { toast } = useToast();
  const { region, country, number, weekdays } = useRegion();
  const list = useApi<Location[]>("/api/locations");
  const [editing, setEditing] = React.useState<Location | "new" | null>(null);
  const [removing, setRemoving] = React.useState<Location | null>(null);
  if (list.error) return <LoadError title="Couldn’t load locations" message={list.error.message} retry={list.reload} />;
  if (!list.data) return <PageSkeleton />;
  const names = weekdays();
  return (
    <>
      <Panel title="Locations" description="Places people work from. Anyone without one uses the organization’s settings." actions={<Button size="sm" onClick={() => setEditing("new")}><Plus /> Add location</Button>}>
        {list.data.length === 0 ? <EmptyState icon={MapPin} title="No locations yet" description="Add one for each country or office with its own time zone, holidays or working week." /> : (
          <ul className="divide-y">
            {list.data.map(l => (
              <li key={l.id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium">{l.name}{l.legalEntity && <span className="font-normal text-muted-foreground"> · {l.legalEntity}</span>}</p>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">{country(l.country)} · {l.currency} · {l.timezone.replace(/_/g, " ")}</p>
                  <p className="text-[12.5px] text-muted-foreground">{weekOrder(region.weekStart).filter(d => l.workDays.includes(d)).map(d => names[d]).join(", ")} · {number(l.people)} {l.people === 1 ? "person" : "people"}</p>
                </div>
                <Button variant="ghost" size="icon" aria-label={`Edit ${l.name}`} onClick={() => setEditing(l)}><Pencil /></Button>
                <Button variant="ghost" size="icon" aria-label={`Delete ${l.name}`} onClick={() => setRemoving(l)}><Trash2 /></Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {editing && <LocationDialog location={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
      {removing && (
        <ConfirmDialog title={`Delete ${removing.name}?`} action="Delete location" onClose={() => setRemoving(null)} onConfirm={async () => { await api(`/api/locations/${removing.id}`, { method: "DELETE" }); toast({ title: "Location deleted" }); setRemoving(null); list.reload(); }}>
          Its country, currency, time zone and working days are removed. This can’t be undone. A location with people assigned can’t be deleted.
        </ConfirmDialog>
      )}
    </>
  );
}
