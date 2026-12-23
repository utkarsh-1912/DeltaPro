"use client";

import * as React from "react";
import { Copy, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { Callout, FieldLabel, Panel } from "@/components/page";
import { useRegion } from "@/components/region";
import { api } from "@/components/use-api";
import { SettingsForm, startValues } from "./settings-form";
import { Busy, ConfirmDialog, FormError } from "./shared";
import type { Connection, PluginDetail } from "./types";

function Address({ label, value }: { label: string; value: string }) {
  const { toast } = useToast();
  const id = React.useId();
  return (
    <div className="space-y-1.5">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex gap-2">
        <Input id={id} readOnly value={value} onFocus={e => e.target.select()} className="font-mono text-[12px]" />
        <Button type="button" variant="outline" size="icon" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => navigator.clipboard.writeText(value).then(() => toast({ title: "Copied" }), () => toast({ variant: "destructive", title: "Couldn't copy. Select the text and copy it." }))}><Copy className="h-4 w-4" /></Button>
      </div>
    </div>
  );
}

/** Settings, sign-in, test and sync of one connection. */
export function ConnectionPanel({ plugin, connection: c, onChanged }: { plugin: PluginDetail; connection: Connection; onChanged: () => void }) {
  const { toast } = useToast();
  const { moment } = useRegion();
  const eventTypes = plugin.private ? [] : plugin.events.map(e => e.type);
  const [values, setValues] = React.useState(() => startValues(plugin.settings, plugin.defaultEvents, c));
  const [name, setName] = React.useState(c.name);
  const [busy, setBusy] = React.useState<"save" | "test" | "sync" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [outcome, setOutcome] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [removing, setRemoving] = React.useState(false);
  const on = plugin.install?.status === "ACTIVE";
  const connected = !!c.credentialsSet.__oauth;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("save");
    setError(null);
    try {
      await api(`/api/integrations/${c.id}`, { method: "PATCH", json: { name, config: values.config, credentials: values.credentials, ...(eventTypes.length ? { events: values.events } : {}) } });
      setValues(v => ({ ...v, credentials: {} }));
      toast({ title: "Settings saved" });
      onChanged();
    } catch (err: any) { setError(err.message); }
    setBusy(null);
  };
  const test = async () => {
    setBusy("test");
    setOutcome(null);
    try {
      const r = await api(`/api/integrations/${c.id}/test`, { method: "POST" });
      setOutcome(r.ok ? { ok: true, text: r.note ?? "It works." } : { ok: false, text: r.error });
    } catch (err: any) { setOutcome({ ok: false, text: err.message }); }
    setBusy(null);
  };
  const sync = async () => {
    setBusy("sync");
    setOutcome(null);
    try {
      const r = await api(`/api/integrations/${c.id}/sync`, { method: "POST" });
      const first = r.results.find((x: any) => !x.ok)?.message;
      setOutcome({ ok: !r.failed, text: `${r.total - r.failed} of ${r.total} people brought in.${first ? ` First problem: ${first}` : ""}` });
      onChanged();
    } catch (err: any) { setOutcome({ ok: false, text: err.message }); }
    setBusy(null);
  };

  return (
    <Panel
      title={plugin.connections.length > 1 ? c.name : "Settings"}
      actions={<>
        {plugin.abilities.sync && <Button variant="outline" size="sm" onClick={sync} disabled={!on || busy !== null}>{busy === "sync" && <Busy />}Sync now</Button>}
        <Button variant="outline" size="sm" onClick={test} disabled={!on || busy !== null}>{busy === "test" && <Busy />}Test</Button>
      </>}
    >
      <form onSubmit={save} className="space-y-4 p-4">
        <div aria-live="polite">{outcome && <Callout tone={outcome.ok ? "ok" : "danger"}>{outcome.text}</Callout>}</div>
        {c.lastError && !outcome && <Callout tone="warn" title="The last message that failed said">{c.lastError}</Callout>}
        {plugin.abilities.signIn && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-3 text-[13px]">
            <p>{connected ? `Connected to ${plugin.name}.` : `Not connected to ${plugin.name} yet.`}</p>
            {on ? <Button asChild size="sm" variant={connected ? "outline" : "default"}><a href={`/api/integrations/${c.id}/oauth`}>{connected ? "Connect again" : "Connect"}</a></Button> : null}
          </div>
        )}
        {c.scimBaseUrl ? <Address label="Address for your identity provider" value={c.scimBaseUrl} /> : c.webhookUrl && <Address label={`Address for ${plugin.name} to call`} value={c.webhookUrl} />}
        {plugin.abilities.several && plugin.connections.length > 1 && <div className="space-y-1.5"><FieldLabel htmlFor={`name-${c.id}`}>Name</FieldLabel><Input id={`name-${c.id}`} required maxLength={100} value={name} onChange={e => setName(e.target.value)} /></div>}
        <SettingsForm fields={plugin.settings} eventTypes={eventTypes} values={values} onChange={setValues} connection={c} signIn={plugin.abilities.signIn} />
        <FormError>{error}</FormError>
        <div className="flex flex-wrap items-center gap-2">
          {(plugin.settings.length > 0 || eventTypes.length > 0) && <Button type="submit" disabled={busy !== null}>{busy === "save" && <Busy />}Save</Button>}
          {plugin.connections.length > 1 && <Button type="button" variant="ghost" onClick={() => setRemoving(true)} disabled={busy !== null}>Remove this connection</Button>}
          {c.lastSyncAt && <p className="text-[12px] text-muted-foreground">Last synced {moment(c.lastSyncAt)}</p>}
        </div>
      </form>
      {removing && (
        <ConfirmDialog title={`Remove ${c.name}?`} action="Remove" onClose={() => setRemoving(false)} onConfirm={async () => { await api(`/api/integrations/${c.id}`, { method: "DELETE" }); setRemoving(false); onChanged(); }}>
          Its settings, secrets and activity log are deleted. The plugin&apos;s other connections stay.
        </ConfirmDialog>
      )}
    </Panel>
  );
}

/** A second connection for a built-in plugin, such as another channel or address. */
export function AddConnection({ plugin, onChanged }: { plugin: PluginDetail; onChanged: () => void }) {
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [values, setValues] = React.useState(() => startValues(plugin.settings, plugin.defaultEvents));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const start = () => { setName(""); setValues(startValues(plugin.settings, plugin.defaultEvents)); setError(null); setOpen(true); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/integrations", { method: "POST", json: { provider: plugin.provider, name, ...values } });
      setOpen(false);
      onChanged();
    } catch (err: any) { setError(err.message); }
    setBusy(false);
  };
  return (
    <>
      <Button variant="outline" onClick={start}><Plus className="h-4 w-4" />Add another connection</Button>
      <Dialog open={open} onOpenChange={o => !busy && setOpen(o)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Another {plugin.name} connection</DialogTitle><DialogDescription>It works next to the one you have, with its own settings.</DialogDescription></DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5"><FieldLabel htmlFor="connection-name">Name</FieldLabel><Input id="connection-name" required maxLength={100} value={name} onChange={e => setName(e.target.value)} placeholder="Lisbon team" /></div>
            <SettingsForm fields={plugin.settings} eventTypes={plugin.events.map(e => e.type)} values={values} onChange={setValues} signIn={plugin.abilities.signIn} />
            <FormError>{error}</FormError>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy && <Busy />}Add</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
