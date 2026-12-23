"use client";

import * as React from "react";
import { useSession } from "next-auth/react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FieldLabel } from "@/components/page";
import { useRegion } from "@/components/region";
import { api, useApi } from "@/components/use-api";
import { useToast } from "@/hooks/use-toast";
import { isTimezone } from "@/lib/region";
import { NO_DEPARTMENT, ROLES, WORKER_TYPES, displayName, type DirectoryFilters, type Location, type Person, type WorkerType } from "./types";

const NONE = "none";

/** Adds a person, or edits one. `person` may come from the directory, so the emergency contact is only sent when it was changed. */
export function PersonDialog({ person, onClose, onSaved }: { person?: Person; onClose: () => void; onSaved: (id: string) => void }) {
  const { toast } = useToast();
  const { data: session } = useSession();
  const { region, country } = useRegion();
  const people = useApi<{ id: string; name: string | null; email: string; isActive: boolean }[]>("/api/employees/options");
  const filters = useApi<DirectoryFilters>("/api/employees/filters");
  const locations = useApi<Location[]>("/api/locations");
  const isAdmin = session?.user?.role === "ADMIN";
  const p = person?.profile;
  const [f, setF] = React.useState({
    name: person?.name ?? "", email: person?.email ?? "", role: person?.role ?? "USER", employeeId: p?.employeeId ?? "",
    department: p?.department ?? "", designation: p?.designation ?? "", phoneNumber: p?.phoneNumber ?? "", managerId: person?.managerId ?? NONE,
    workerType: (p?.workerType ?? "EMPLOYEE") as WorkerType, locationId: p?.locationId ?? NONE, timezone: p?.timezone ?? "",
    status: p?.status === "ON_LEAVE" ? "ON_LEAVE" : "ACTIVE", emergencyContact: person?.emergencyContact ?? "",
  });
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const text = (k: "name" | "email" | "employeeId" | "department" | "designation" | "phoneNumber" | "timezone" | "emergencyContact") => ({ id: `person-${k}`, value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) });
  const zones = React.useMemo(() => Intl.supportedValuesOf("timeZone"), []);
  const departments = (filters.data?.departments ?? []).filter(d => d !== NO_DEPARTMENT);
  // The current manager stays listed even if they have left, and while the list loads.
  const everyone: { id: string; name: string | null; email: string; isActive: boolean }[] = people.data ?? (person?.manager ? [{ ...person.manager, isActive: true }] : []);
  const managers = everyone.filter(x => x.id !== person?.id && (x.isActive || x.id === person?.managerId));
  const place = locations.data?.find(l => l.id === f.locationId);
  const canSeeContact = person?.emergencyContact !== undefined;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const timezone = f.timezone.trim();
    if (timezone && !isTimezone(timezone)) { setError("Choose a timezone from the list, such as Africa/Nairobi."); return; }
    setSaving(true);
    setError(null);
    const shared = {
      name: f.name, department: f.department || null, designation: f.designation || null, phoneNumber: f.phoneNumber || null, workerType: f.workerType,
      managerId: f.managerId === NONE ? null : f.managerId, locationId: f.locationId === NONE ? null : f.locationId, timezone: timezone || null, employeeId: f.employeeId,
    };
    try {
      if (person) {
        await api(`/api/employees/${person.id}`, {
          method: "PATCH",
          json: {
            ...shared,
            ...(isAdmin && f.role !== person.role ? { role: f.role } : {}),
            ...(person.isActive && f.status !== p?.status ? { status: f.status } : {}),
            ...(canSeeContact ? { emergencyContact: f.emergencyContact || null } : {}),
          },
        });
        toast({ title: "Details saved" });
        onSaved(person.id);
      } else {
        const created = await api<Person>("/api/employees", { method: "POST", json: { ...shared, email: f.email, role: f.role } });
        toast({ title: `${displayName(created)} added` });
        onSaved(created.id);
      }
    } catch (err: any) { setError(err.message); setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{person ? `Edit ${displayName(person)}` : "Add a person"}</DialogTitle>
            <DialogDescription>{person ? "Changes show in the directory straight away." : "They sign in with single sign-on, or choose a password with “Forgot password” on the sign-in page."}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><FieldLabel htmlFor="person-name">Full name</FieldLabel><Input {...text("name")} required maxLength={100} /></div>
            {person
              ? <div className="space-y-1.5"><FieldLabel htmlFor="person-emergencyContact">Emergency contact</FieldLabel><Input {...text("emergencyContact")} maxLength={100} disabled={!canSeeContact} /></div>
              : <div className="space-y-1.5"><FieldLabel htmlFor="person-email">Work email</FieldLabel><Input {...text("email")} type="email" required /></div>}
            <div className="space-y-1.5"><FieldLabel htmlFor="person-designation">Job title</FieldLabel><Input {...text("designation")} maxLength={100} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="person-department">Department</FieldLabel><Input {...text("department")} list="person-departments" maxLength={100} /><datalist id="person-departments">{departments.map(d => <option key={d} value={d} />)}</datalist></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="person-manager">Manager</FieldLabel>
              <Select value={f.managerId} onValueChange={v => setF({ ...f, managerId: v })}><SelectTrigger id="person-manager"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>No manager</SelectItem>
                  {managers.map(x => <SelectItem key={x.id} value={x.id}>{displayName(x)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><FieldLabel htmlFor="person-phoneNumber">Phone</FieldLabel><Input {...text("phoneNumber")} type="tel" maxLength={40} /></div>
          </div>
          <div className="space-y-1.5"><FieldLabel htmlFor="person-type">Works as</FieldLabel>
            <Select value={f.workerType} onValueChange={v => setF({ ...f, workerType: v as WorkerType })}><SelectTrigger id="person-type"><SelectValue /></SelectTrigger>
              <SelectContent>{WORKER_TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
            </Select>
            <p className="text-[12px] text-muted-foreground">{WORKER_TYPES.find(t => t.value === f.workerType)!.hint}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><FieldLabel htmlFor="person-location">Location</FieldLabel>
              <Select value={f.locationId} disabled={!locations.data} onValueChange={v => setF({ ...f, locationId: v })}><SelectTrigger id="person-location"><SelectValue placeholder={p?.location?.name} /></SelectTrigger>
                <SelectContent><SelectItem value={NONE}>No location</SelectItem>{(locations.data ?? []).map(l => <SelectItem key={l.id} value={l.id}>{l.name}, {country(l.country)}</SelectItem>)}</SelectContent>
              </Select>
              <p className="text-[12px] text-muted-foreground">{locations.error ? `Locations didn’t load. ${locations.error.message}` : "Sets their holidays, working days and currency."}</p>
            </div>
            <div className="space-y-1.5"><FieldLabel htmlFor="person-timezone">Timezone, if different</FieldLabel><Input {...text("timezone")} list="person-zones" autoComplete="off" placeholder={place?.timezone ?? region.timezone} /><datalist id="person-zones">{zones.map(z => <option key={z} value={z} />)}</datalist>
              <p className="text-[12px] text-muted-foreground">For someone who works away from their location.</p>
            </div>
            <div className="space-y-1.5"><FieldLabel htmlFor="person-employeeId">Employee ID</FieldLabel><Input {...text("employeeId")} maxLength={40} placeholder={person ? undefined : "Made for you if empty"} /></div>
            {(isAdmin || !person) && (
              <div className="space-y-1.5"><FieldLabel htmlFor="person-role">Access</FieldLabel>
                <Select value={f.role} onValueChange={v => setF({ ...f, role: v })}><SelectTrigger id="person-role"><SelectValue /></SelectTrigger>
                  <SelectContent>{ROLES.filter(r => isAdmin || r.value !== "ADMIN").map(r => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            {person?.isActive && (
              <div className="space-y-1.5"><FieldLabel htmlFor="person-status">Status</FieldLabel>
                <Select value={f.status} onValueChange={v => setF({ ...f, status: v })}><SelectTrigger id="person-status"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="ACTIVE">Active</SelectItem><SelectItem value="ON_LEAVE">On long leave</SelectItem></SelectContent>
                </Select>
              </div>
            )}
          </div>
          {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} {person ? "Save details" : "Add person"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
