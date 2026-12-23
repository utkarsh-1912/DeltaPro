"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { CheckCircle2, Lock, Pause, Play, ShieldAlert, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Callout, DescriptionList, EmptyState, PageHeader, PageSkeleton, Panel, Segmented } from "@/components/page";
import { useRegion } from "@/components/region";
import { api, useApi } from "@/components/use-api";
import { ActivityLog } from "@/components/plugins/activity-log";
import { AddConnection, ConnectionPanel } from "@/components/plugins/connection-panel";
import { ManifestDetails } from "@/components/plugins/manifest-details";
import { SettingsForm, startValues } from "@/components/plugins/settings-form";
import { Busy, ConfirmDialog, FormError, PluginIcon, PluginStatusPill } from "@/components/plugins/shared";
import type { PluginDetail } from "@/components/plugins/types";

/** First-time install: settings, then agreeing to exactly what is shown next to it. */
function Install({ plugin: p, onDone }: { plugin: PluginDetail; onDone: () => void }) {
  const { toast } = useToast();
  const existing = p.connections.length > 0;
  const [values, setValues] = React.useState(() => startValues(p.settings, p.defaultEvents));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/api/plugins/${p.key}`, { method: "POST", json: { digest: p.digest, ...(existing ? {} : values) } });
      toast({ title: `${p.name} installed`, description: p.abilities.signIn && !existing ? `Connect it to ${p.name} next.` : undefined });
      onDone();
    } catch (err: any) { setError(err.message); setBusy(false); }
  };
  if (p.requiredPlan) {
    return <div className="surface"><EmptyState icon={Lock} title={`Part of the ${p.requiredPlan} plan`} description={`Change the plan to install ${p.name}.`} action={<Button asChild><Link href="/organization">Compare plans</Link></Button>} /></div>;
  }
  return (
    <Panel title={existing ? "Already in use" : "Install"} description={existing ? "This was connected before plugins listed what they can access. Read it, then agree to keep using it. Your settings stay." : "You can change these later."}>
      <form onSubmit={submit} className="space-y-4 p-4">
        {!existing && <SettingsForm fields={p.settings} eventTypes={p.events.map(e => e.type)} values={values} onChange={setValues} signIn={p.abilities.signIn} />}
        <FormError>{error}</FormError>
        <Button type="submit" disabled={busy}>{busy && <Busy />}Agree and {existing ? "keep using it" : "install"}</Button>
        <p className="text-[12px] text-muted-foreground">You agree to the access and data listed on this page for everyone in your organization.</p>
      </form>
    </Panel>
  );
}

function Plugin({ id }: { id: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const { moment } = useRegion();
  const { data: p, error, reload } = useApi<PluginDetail>(`/api/plugins/${encodeURIComponent(id)}`);
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState<string | null>(null);
  const [removing, setRemoving] = React.useState(false);
  const [removed, setRemoved] = React.useState<{ removed: string; notes: string[] } | null>(null);
  const [logOf, setLogOf] = React.useState<string | null>(null);

  if (removed) {
    return (
      <div className="surface">
        <EmptyState icon={CheckCircle2} title={`${removed.removed} was removed`} className="pb-6" />
        <ul className="mx-auto max-w-md list-disc space-y-1.5 px-8 pb-6 text-[13px] text-muted-foreground">{removed.notes.map(n => <li key={n}>{n}</li>)}</ul>
        <div className="flex justify-center pb-10"><Button asChild variant="outline"><Link href="/integrations">Back to plugins</Link></Button></div>
      </div>
    );
  }
  if (error) return <div className="surface"><EmptyState title={error.status === 404 ? "No such plugin" : "Couldn't load this plugin"} description={error.message} action={error.status === 404 ? <Button asChild variant="outline"><Link href="/integrations">Back to plugins</Link></Button> : <Button variant="outline" onClick={reload}>Try again</Button>} /></div>;
  if (!p) return <PageSkeleton />;

  const change = async (body: { action: "pause" | "resume" } | { action: "agree"; digest: string }) => {
    setBusy(true);
    setFailed(null);
    try {
      await api(`/api/plugins/${encodeURIComponent(id)}`, { method: "PATCH", json: body });
      toast({ title: body.action === "pause" ? `${p.name} is paused` : `${p.name} is on` });
    } catch (e: any) { setFailed(e.message); }
    await reload();
    setBusy(false);
  };
  const status = p.install?.status;
  const connection = p.connections.find(c => c.id === logOf) ?? p.connections[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3"><PluginIcon category={p.category} />{p.name}{status && <PluginStatusPill status={status} />}</span>}
        description={p.summary}
        actions={p.install && <>
          {status === "ACTIVE" && <Button variant="outline" disabled={busy} onClick={() => change({ action: "pause" })}><Pause className="h-4 w-4" />Pause</Button>}
          {status === "PAUSED" && <Button disabled={busy} onClick={() => change({ action: "resume" })}><Play className="h-4 w-4" />Resume</Button>}
          <Button variant="outline" disabled={busy} onClick={() => setRemoving(true)}><Trash2 className="h-4 w-4" />Remove</Button>
        </>}
      />
      {failed && <div role="alert"><Callout tone="danger">{failed}</Callout></div>}
      {params.get("oauth_error") && <Callout tone="danger" title="Not connected">{params.get("oauth_error")}</Callout>}
      {params.get("connected") && !params.get("oauth_error") && <Callout tone="ok">{p.name} is connected.</Callout>}
      {status === "PAUSED" && <Callout tone="warn" title="Paused">Nothing is sent or received. Events that happen meanwhile are not sent later.</Callout>}
      {status === "NEEDS_REVIEW" && (
        <Callout tone="warn" icon={ShieldAlert} title={`Version ${p.version} asks for more than you agreed to`}>
          <p>The plugin is stopped. What&apos;s new is marked below. Agree to turn it back on, or remove it.</p>
          <Button size="sm" className="mt-2" disabled={busy} onClick={() => change({ action: "agree", digest: p.digest })}>{busy && <Busy />}Agree and turn on</Button>
        </Callout>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <Panel title="What it does"><p className="whitespace-pre-line px-4 py-3 text-[13px] text-muted-foreground">{p.description}</p></Panel>
          {!p.install ? <Install plugin={p} onDone={reload} /> : (
            <>
              {p.connections.map(c => <ConnectionPanel key={c.id} plugin={p} connection={c} onChanged={reload} />)}
              {status === "ACTIVE" && p.abilities.several && <AddConnection plugin={p} onChanged={reload} />}
              {p.abilities.sends && connection && (
                <div className="space-y-2">
                  {p.connections.length > 1 && p.connections.length < 5 && <Segmented value={connection.id} onChange={setLogOf} options={p.connections.map(c => ({ value: c.id, label: c.name }))} />}
                  <ActivityLog key={connection.id} connectionId={connection.id} canRetry={status === "ACTIVE"} />
                </div>
              )}
            </>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <ManifestDetails plugin={p} />
          <Panel title="About">
            <DescriptionList items={[
              { label: "Made by", value: p.private ? `${p.publisher}. Private to your organization, not reviewed by DeltaPro.` : p.publisher },
              { label: "Version", value: p.version },
              { label: "Category", value: p.category },
              ...(p.install ? [{ label: "Installed", value: moment(p.install.createdAt, "date") }, ...(p.install.agreedBy ? [{ label: "Agreed by", value: p.install.agreedBy }] : [])] : []),
              { label: "Fingerprint", value: <span className="break-all font-mono text-[12px]">{p.digest.slice(0, 16)}</span> },
            ]} />
          </Panel>
        </div>
      </div>

      {removing && (
        <ConfirmDialog title={`Remove ${p.name}?`} action="Remove" onClose={() => setRemoving(false)} onConfirm={async () => { setRemoved(await api(`/api/plugins/${encodeURIComponent(id)}`, { method: "DELETE" })); router.replace(`/integrations/${id}`); }}>
          It stops now. Its settings, secrets, activity log and links to items on the other side are deleted. This can&apos;t be undone.
        </ConfirmDialog>
      )}
    </div>
  );
}

export default function PluginPage() {
  const { key } = useParams<{ key: string }>();
  const { data: session, status } = useSession();
  if (status === "loading") return <PageSkeleton />;
  if (session?.user?.role !== "ADMIN") return <div className="surface"><EmptyState icon={Lock} title="Only admins manage plugins" description="Ask an admin if you need DeltaPro connected to another tool." /></div>;
  return <React.Suspense fallback={<PageSkeleton />}><Plugin key={key} id={key} /></React.Suspense>;
}
