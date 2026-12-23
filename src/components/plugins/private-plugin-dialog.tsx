"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { FieldLabel } from "@/components/page";
import { api } from "@/components/use-api";
import { ManifestDetails } from "./manifest-details";
import { SettingsForm, startValues } from "./settings-form";
import { Busy, FormError } from "./shared";
import type { ManifestView } from "./types";

type Checked = ManifestView & { key: string; installedVersion: string | null };

const EXAMPLE = JSON.stringify({
  schemaVersion: 1, id: "door-board", version: "1.0.0", name: "Door board", summary: "Shows approved time off on the office screen.",
  description: "Sends a line to our own screen service when time off is approved.", publisher: "Our IT team", category: "Build your own",
  permissions: [{ permission: "leave:read", reason: "To show who is away." }], hosts: ["screens.example.com"],
  settings: [{ key: "token", label: "Screen token", type: "secret", scope: "credentials", required: true }],
  events: [{ type: "leave.approved", fields: ["user.name", "request.startDate", "request.endDate"] }],
  actions: [{ event: "leave.approved", method: "POST", url: "https://screens.example.com/lines", headers: { Authorization: "Bearer {{secrets.token}}" }, body: { text: "{{data.user.name}} is away", from: "{{data.request.startDate}}", to: "{{data.request.endDate}}" } }],
  dataSent: ["Name and dates of approved time off."],
}, null, 2);

/** Paste, read what it would do, then install. */
export function PrivatePluginDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { toast } = useToast();
  const [text, setText] = React.useState("");
  const [checked, setChecked] = React.useState<{ manifest: unknown; view: Checked } | null>(null);
  const [values, setValues] = React.useState(() => startValues([], []));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (!checked) {
        let manifest: unknown;
        try { manifest = JSON.parse(text); } catch { throw new Error("That isn't valid JSON. Check for a missing comma or quote."); }
        const view = await api<Checked>("/api/plugins/private/check", { method: "POST", json: { manifest } });
        setChecked({ manifest, view });
        setValues(startValues(view.settings, []));
      } else {
        const { view, manifest } = checked;
        const saved = await api("/api/plugins/private", { method: "POST", json: { manifest, digest: view.digest, config: values.config, credentials: values.credentials } });
        toast({ title: view.installedVersion ? `${view.name} updated` : `${view.name} installed`, description: saved.install.status === "NEEDS_REVIEW" ? "It asks for more than before, so it waits for your agreement." : undefined });
        router.push(`/integrations/${view.key}`);
        return;
      }
    } catch (err: any) { setError(err.message); }
    setBusy(false);
  };

  const view = checked?.view;
  return (
    <Dialog open onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{view ? view.installedVersion ? `Update ${view.name} from ${view.installedVersion} to ${view.version}` : `Install ${view.name} ${view.version}` : "Add a private plugin"}</DialogTitle>
          <DialogDescription>{view ? `${view.summary} Written by ${view.publisher}. DeltaPro hasn't reviewed it.` : "For your organization only. A manifest says which events to send, which fields, and to which address. It can't contain code."}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {view ? (
            <>
              <ManifestDetails plugin={view} />
              {!view.installedVersion && <SettingsForm fields={view.settings} eventTypes={[]} values={values} onChange={setValues} />}
            </>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between"><FieldLabel htmlFor="manifest">Manifest (JSON)</FieldLabel><Button type="button" variant="ghost" size="sm" onClick={() => setText(EXAMPLE)}>Use an example</Button></div>
              <Textarea id="manifest" required spellCheck={false} rows={14} className="font-mono text-[12px]" value={text} onChange={e => setText(e.target.value)} />
            </div>
          )}
          <FormError>{error}</FormError>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => { if (view) { setChecked(null); setError(null); } else onClose(); }}>{view ? "Back" : "Cancel"}</Button>
            <Button type="submit" disabled={busy}>{busy && <Busy />}{view ? view.installedVersion ? "Update" : "Agree and install" : "Check"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
