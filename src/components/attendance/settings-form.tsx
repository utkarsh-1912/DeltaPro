"use client";

import * as React from "react";
import { Loader2, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { FieldLabel, Panel } from "@/components/page";
import { api, useApi } from "@/components/use-api";
import { useToast } from "@/hooks/use-toast";
import { currentPosition, type AttendanceSettings } from "./types";

const toForm = (s: AttendanceSettings) => ({
  geofencingEnabled: s.geofencingEnabled, wfhAllowed: s.wfhAllowed, autoLogoutOutOfRange: s.autoLogoutOutOfRange,
  officeLat: s.officeLat === null ? "" : String(s.officeLat), officeLng: s.officeLng === null ? "" : String(s.officeLng),
  allowedRadius: String(s.allowedRadius), maxAccuracyMeters: String(s.maxAccuracyMeters), autoLogoutHours: String(s.autoLogoutHours),
});
type Form = ReturnType<typeof toForm>;

/** Attendance rules for HR and admins. The office check stays off until a location is set. */
export function AttendanceSettingsForm({ settings, onSaved }: { settings: AttendanceSettings; onSaved: () => void }) {
  const { toast } = useToast();
  const [f, setF] = React.useState<Form>(() => toForm(settings));
  const [busy, setBusy] = React.useState<"save" | "locate" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => { setF(toForm(settings)); }, [settings]);
  const located = f.officeLat.trim() !== "" && f.officeLng.trim() !== "";
  const locations = useApi<{ officeLat: number | null }[]>("/api/locations");
  const elsewhere = !!locations.data?.some(l => l.officeLat !== null);
  const place = (patch: Partial<Form>) => setF(old => {
    const next = { ...old, ...patch };
    return elsewhere || (next.officeLat.trim() && next.officeLng.trim()) ? next : { ...next, geofencingEnabled: false };
  });
  const number = (k: "allowedRadius" | "maxAccuracyMeters" | "autoLogoutHours", label: string, min: number, max: number) => (
    <div className="space-y-1.5"><FieldLabel htmlFor={`att-${k}`}>{label}</FieldLabel><Input id={`att-${k}`} type="number" required min={min} max={max} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></div>
  );
  const toggle = (k: "wfhAllowed" | "geofencingEnabled" | "autoLogoutOutOfRange", title: string, hint: string, disabled = false) => (
    <div className="flex items-start justify-between gap-4 px-4 py-3">
      <label htmlFor={`att-${k}`}><span className="block text-[13.5px] font-medium">{title}</span><span className="text-[12.5px] text-muted-foreground">{hint}</span></label>
      <Switch id={`att-${k}`} checked={f[k]} disabled={disabled} onCheckedChange={v => setF({ ...f, [k]: v })} />
    </div>
  );
  const locate = async () => {
    setBusy("locate");
    setError(null);
    try {
      const at = await currentPosition();
      place({ officeLat: at.latitude.toFixed(6), officeLng: at.longitude.toFixed(6) });
    } catch (e: any) { setError(e.message); } finally { setBusy(null); }
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("save");
    setError(null);
    const coordinate = (v: string) => (v.trim() ? Number(v) : null);
    try {
      await api("/api/attendance/settings", {
        method: "PATCH",
        json: { ...f, officeLat: coordinate(f.officeLat), officeLng: coordinate(f.officeLng), allowedRadius: Number(f.allowedRadius), maxAccuracyMeters: Number(f.maxAccuracyMeters), autoLogoutHours: Number(f.autoLogoutHours) },
      });
      toast({ title: "Attendance settings saved" });
      onSaved();
    } catch (err: any) { setError(err.message); } finally { setBusy(null); }
  };
  return (
    <form onSubmit={save} className="space-y-4">
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Panel title="Rules">
          <div className="divide-y">
            {toggle("wfhAllowed", "Allow remote work", "People can clock in as remote. Their location is never asked for.")}
            {toggle("geofencingEnabled", "Check office clock-ins", located || elsewhere ? "Office clock-ins must be inside the radius." : "Set the office location first.", !located && !elsewhere)}
            {toggle("autoLogoutOutOfRange", "Clock out people who leave", "Checked every few minutes while the attendance page is open.", !f.geofencingEnabled)}
            <div className="px-4 py-3">{number("autoLogoutHours", "Close forgotten sessions after (hours)", 1, 24)}</div>
          </div>
        </Panel>
        <Panel title="Main office" description="For everyone whose own location has no office set under Organization." actions={<Button type="button" size="sm" variant="outline" onClick={locate} disabled={busy !== null}>{busy === "locate" ? <Loader2 className="animate-spin" /> : <MapPin />} Use my location</Button>}>
          <div className="space-y-3 p-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><FieldLabel htmlFor="att-lat">Latitude</FieldLabel><Input id="att-lat" type="number" step="any" min={-90} max={90} value={f.officeLat} onChange={e => place({ officeLat: e.target.value })} /></div>
              <div className="space-y-1.5"><FieldLabel htmlFor="att-lng">Longitude</FieldLabel><Input id="att-lng" type="number" step="any" min={-180} max={180} value={f.officeLng} onChange={e => place({ officeLng: e.target.value })} /></div>
              {number("allowedRadius", "Radius (metres)", 10, 50000)}
              {number("maxAccuracyMeters", "Least accurate GPS allowed (metres)", 5, 5000)}
            </div>
            {located && <a className="inline-block text-[12.5px] text-primary hover:underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${f.officeLat}&mlon=${f.officeLng}#map=17/${f.officeLat}/${f.officeLng}`}>Check it on the map</a>}
          </div>
        </Panel>
      </div>
      {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
      <div className="flex justify-end"><Button type="submit" disabled={busy !== null || JSON.stringify(f) === JSON.stringify(toForm(settings))}>{busy === "save" && <Loader2 className="animate-spin" />} Save settings</Button></div>
    </form>
  );
}
