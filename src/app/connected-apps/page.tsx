"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { AppWindow, Copy, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Callout, EmptyState, FieldLabel, PageHeader, PageSkeleton, PageTabs, Panel, StatusPill, Tag } from "@/components/page";
import { useRegion } from "@/components/region";
import { api, useApi } from "@/components/use-api";
import { Busy, ConfirmDialog, FormError } from "@/components/plugins/shared";
import type { ScopeView } from "@/components/plugins/types";

type Grant = { id: string; mine: boolean; person: string; appName: string; appHost: string; clientId: string; scopes: ScopeView[]; createdAt: string; lastUsedAt: string | null };
type Waiting = { clientId: string; name: string; host: string; askedBy: string[] };
type Client = { clientId: string; name: string; host: string; allowed: boolean; maxScopes: string[]; updatedAt: string };
type Data = { address: string; included: boolean; requiredPlan: string | null; connections: Grant[]; admin: { waiting: Waiting[]; clients: Client[]; scopes: ScopeView[] } | null };

/** Allow an app, and the most it may ever be given. */
function AllowDialog({ client, scopes, onClose, onSaved }: { client: Partial<Client> | null; scopes: ScopeView[]; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [clientId, setClientId] = React.useState(client?.clientId ?? "");
  const [max, setMax] = React.useState<string[]>(client?.maxScopes?.length ? client.maxScopes : scopes.filter(s => !s.writes).map(s => s.scope));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/connected-apps/clients", { method: "PUT", json: { clientId, allowed: true, maxScopes: max } });
      toast({ title: "App allowed" });
      onSaved();
    } catch (err: any) { setError(err.message); setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{client?.name ? `Allow ${client.name}` : "Allow an app"}</DialogTitle><DialogDescription>Each person still decides for themselves, and never gets more than their own role allows.</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <FieldLabel htmlFor="client-id">App address</FieldLabel>
            <Input id="client-id" type="url" required readOnly={!!client?.name} value={clientId} onChange={e => setClientId(e.target.value)} placeholder="https://assistant.example.com/oauth/client.json" aria-describedby="client-id-help" />
            <p id="client-id-help" className="text-[12px] text-muted-foreground">The https address that identifies the app. Its maker publishes it. Check that the domain is really theirs.</p>
          </div>
          <fieldset>
            <legend className="text-[12.5px] font-medium">The most it may be given</legend>
            <ul className="mt-2 space-y-2.5">
              {scopes.map(s => (
                <li key={s.scope}><label className="flex items-start gap-2.5 text-[13px]">
                  <Checkbox className="mt-0.5" checked={max.includes(s.scope)} onCheckedChange={v => setMax(m => v === true ? [...m, s.scope] : m.filter(x => x !== s.scope))} />
                  <span>{s.label}{s.writes && <span className="text-muted-foreground"> (each change is confirmed by the person)</span>}</span>
                </label></li>
              ))}
            </ul>
          </fieldset>
          <FormError>{error}</FormError>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || !max.length}>{busy && <Busy />}{client?.allowed ? "Save" : "Allow"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function GrantRow({ g, showPerson, onRevoke }: { g: Grant; showPerson: boolean; onRevoke: () => void }) {
  const { moment } = useRegion();
  return (
    <li className="flex flex-wrap items-start gap-3 px-4 py-3">
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-[13px] font-medium">{g.appName} <span className="break-all font-normal text-muted-foreground">{g.appHost}</span></p>
        {showPerson && <p className="text-[12.5px]">{g.person}</p>}
        <p className="mt-0.5 text-[12px] text-muted-foreground">Connected {moment(g.createdAt, "date")}. {g.lastUsedAt ? `Last used ${moment(g.lastUsedAt)}.` : "Not used yet."}</p>
        <div className="mt-1.5 flex flex-wrap gap-1">{g.scopes.map(s => <Tag key={s.scope}>{s.label}</Tag>)}</div>
      </div>
      <Button variant="outline" size="sm" onClick={onRevoke}>Disconnect</Button>
    </li>
  );
}

function ConnectedApps() {
  const { data: session } = useSession();
  const prefill = useSearchParams().get("client");
  const { toast } = useToast();
  const { data, error, reload } = useApi<Data>("/api/connected-apps");
  const [tab, setTab] = React.useState<"mine" | "all" | "rules">(prefill ? "rules" : "mine");
  const [revoking, setRevoking] = React.useState<Grant | null>(null);
  const [blocking, setBlocking] = React.useState<Waiting | Client | null>(null);
  const [allowing, setAllowing] = React.useState<{ client: Partial<Client> | null } | null>(prefill ? { client: { clientId: prefill } } : null);

  if (error) return <Callout tone="danger" title="Couldn't load connected apps">{error.message} <button type="button" className="underline" onClick={reload}>Try again</button></Callout>;
  if (!data) return <PageSkeleton />;
  const { admin } = data;
  const view = admin ? tab : "mine";
  const shown = view === "all" ? data.connections : data.connections.filter(g => g.mine);
  const saved = () => { setAllowing(null); reload(); };

  return (
    <div className="space-y-4">
      {!data.included && <Callout tone="info" title={`Part of the ${data.requiredPlan} plan`}>{session?.user?.role === "ADMIN" ? "Change the plan in Settings, Organization to connect assistants." : "Ask an admin if you want to connect an assistant."}</Callout>}
      {admin && <PageTabs value={tab} onChange={setTab} tabs={[{ value: "mine", label: "Yours" }, { value: "all", label: "Everyone's", count: data.connections.length }, { value: "rules", label: "Allowed apps", count: admin.waiting.length || undefined }]} />}

      {view !== "rules" && (
        <Panel title={view === "all" ? "Everyone's connections" : "Your connections"}>
          {shown.length ? <ul className="divide-y">{shown.map(g => <GrantRow key={g.id} g={g} showPerson={view === "all"} onRevoke={() => setRevoking(g)} />)}</ul>
            : <EmptyState icon={AppWindow} title="No connected apps" description="Add DeltaPro to an AI assistant that supports MCP, using the address below." />}
        </Panel>
      )}
      {view === "mine" && data.included && (
        <Panel title="Connect an assistant">
          <div className="space-y-3 p-4 text-[13px]">
            <ol className="list-decimal space-y-1 pl-4 text-muted-foreground">
              <li>In your assistant, add a custom connector or MCP server with this address.</li>
              <li>It opens DeltaPro. Choose what it may see and do.</li>
              <li>Changes it prepares, like a time off request, wait for you to confirm them here.</li>
            </ol>
            <div className="flex max-w-lg gap-2">
              <Input readOnly aria-label="DeltaPro's MCP address" value={data.address} onFocus={e => e.target.select()} className="font-mono text-[12px]" />
              <Button variant="outline" size="icon" aria-label="Copy the address" onClick={() => navigator.clipboard.writeText(data.address).then(() => toast({ title: "Copied" }), () => toast({ variant: "destructive", title: "Couldn't copy. Select the text and copy it." }))}><Copy className="h-4 w-4" /></Button>
            </div>
            <p className="text-[12px] text-muted-foreground">Assistants never get pay, bank or tax details, documents or reviews.</p>
          </div>
        </Panel>
      )}

      {view === "rules" && admin && (
        <>
          {admin.waiting.length > 0 && (
            <Panel title="Waiting for your decision">
              <ul className="divide-y">
                {admin.waiting.map(w => (
                  <li key={w.clientId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1 basis-60"><p className="text-[13px] font-medium">{w.name} <span className="break-all font-normal text-muted-foreground">{w.host}</span></p><p className="text-[12px] text-muted-foreground">Asked for by {w.askedBy.join(", ")}</p></div>
                    <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setBlocking(w)}>Block</Button><Button size="sm" onClick={() => setAllowing({ client: w })}>Allow</Button></div>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Panel title="Apps you decided about" description="Any app that isn't allowed here is blocked." actions={<Button size="sm" variant="outline" onClick={() => setAllowing({ client: null })}><Plus className="h-4 w-4" />Allow an app</Button>}>
            {admin.clients.length ? (
              <ul className="divide-y">
                {admin.clients.map(c => (
                  <li key={c.clientId} className="flex flex-wrap items-start gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1 basis-60">
                      <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium">{c.name}<StatusPill status={c.allowed ? "ACTIVE" : "REJECTED"} label={c.allowed ? "Allowed" : "Blocked"} /></p>
                      <p className="break-all text-[12px] text-muted-foreground">{c.clientId}</p>
                      {c.allowed && <div className="mt-1.5 flex flex-wrap gap-1">{admin.scopes.filter(s => c.maxScopes.includes(s.scope)).map(s => <Tag key={s.scope}>{s.label}</Tag>)}</div>}
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => setAllowing({ client: c })}>{c.allowed ? "Change" : "Allow"}</Button>
                      {c.allowed && <Button size="sm" variant="outline" onClick={() => setBlocking(c)}>Block</Button>}
                    </div>
                  </li>
                ))}
              </ul>
            ) : <EmptyState icon={AppWindow} title="No apps allowed yet" description="People can ask from the app's connect page, or you can allow one by its address." />}
          </Panel>
        </>
      )}

      {allowing && admin && <AllowDialog client={allowing.client} scopes={admin.scopes} onClose={() => setAllowing(null)} onSaved={saved} />}
      {blocking && (
        <ConfirmDialog title={`Block ${blocking.name}?`} action="Block" onClose={() => setBlocking(null)} onConfirm={async () => { await api("/api/connected-apps/clients", { method: "PUT", json: { clientId: blocking.clientId, allowed: false, maxScopes: [] } }); setBlocking(null); await reload(); }}>
          Nobody can connect it, and every connection people have to it stops working now.
        </ConfirmDialog>
      )}
      {revoking && (
        <ConfirmDialog title={`Disconnect ${revoking.appName}?`} action="Disconnect" onClose={() => setRevoking(null)} onConfirm={async () => { await api(`/api/connected-apps/${revoking.id}`, { method: "DELETE" }); setRevoking(null); await reload(); }}>
          It loses access {revoking.mine ? "to your account" : `to ${revoking.person}'s account`} now. What it already read stays with it.
        </ConfirmDialog>
      )}
    </div>
  );
}

export default function ConnectedAppsPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Connected apps" description="AI assistants and other apps that can use DeltaPro as you." />
      <React.Suspense fallback={<PageSkeleton />}><ConnectedApps /></React.Suspense>
    </div>
  );
}
