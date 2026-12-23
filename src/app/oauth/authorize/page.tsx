"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Eye, PencilLine, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Callout, DescriptionList, EmptyState, PageSkeleton } from "@/components/page";
import { api, useApi } from "@/components/use-api";
import { Busy, FormError, useFramed } from "@/components/plugins/shared";
import type { ScopeView } from "@/components/plugins/types";

type App = { name: string; host: string; clientId: string; returnsTo: string; onThisComputer: boolean };
type Ask =
  | { status: "ask"; app: App; organization: string; person: { name: string | null; email: string | null }; scopes: ScopeView[]; refused: string[]; request: string }
  | { status: "blocked"; app: App; isAdmin: boolean; returnUrl: string }
  | { status: "invalid"; app: App; message: string; returnUrl: string };

const Shell = ({ children }: { children: React.ReactNode }) => <div className="surface mx-auto my-6 w-full max-w-lg overflow-hidden">{children}</div>;

function Blocked({ data }: { data: Extract<Ask, { status: "blocked" }> }) {
  const [state, setState] = React.useState<"idle" | "busy" | "asked">("idle");
  const [error, setError] = React.useState<string | null>(null);
  const ask = async () => {
    setState("busy");
    setError(null);
    try { await api("/api/connected-apps/requests", { method: "POST", json: { clientId: data.app.clientId } }); setState("asked"); }
    catch (e: any) { setError(e.message); setState("idle"); }
  };
  return (
    <Shell>
      <EmptyState
        icon={ShieldAlert}
        title={`${data.app.name} isn't allowed here yet`}
        description={data.isAdmin ? `Decide whether people in your organization may connect ${data.app.host}. Then start again from the app.` : `An admin has to allow ${data.app.host} before you can connect it.`}
        action={data.isAdmin ? <Button asChild><Link href={`/connected-apps?client=${encodeURIComponent(data.app.clientId)}`}>Decide now</Link></Button>
          : state === "asked" ? <p role="status" className="text-[13px]">Your admins were told. Try again once they allow it.</p>
          : <Button onClick={ask} disabled={state === "busy"}>{state === "busy" && <Busy />}Ask an admin</Button>}
      />
      <div className="px-6 pb-6 text-center"><FormError>{error}</FormError></div>
    </Shell>
  );
}

function Consent({ data }: { data: Extract<Ask, { status: "ask" }> }) {
  const [chosen, setChosen] = React.useState(() => data.scopes.map(s => s.scope));
  const [busy, setBusy] = React.useState<"yes" | "no" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const answer = async (approve: boolean) => {
    setBusy(approve ? "yes" : "no");
    setError(null);
    try {
      const { redirectTo } = await api<{ redirectTo: string }>("/api/oauth/authorize", { method: "POST", json: { request: data.request, approve, scopes: approve ? chosen : [] } });
      window.location.assign(redirectTo);
    } catch (e: any) { setError(e.message); setBusy(null); }
  };
  return (
    <Shell>
      <div className="space-y-1 border-b px-5 py-4">
        <h1 className="page-title">Connect {data.app.name}?</h1>
        <p className="text-[13px] text-muted-foreground">It will act as you in DeltaPro, with the access you choose below.</p>
      </div>
      <DescriptionList items={[
        { label: "App", value: <><span className="font-medium">{data.app.name}</span><br /><span className="break-all text-muted-foreground">{data.app.host}</span></> },
        { label: "Sends you to", value: <span className="break-all font-medium">{data.app.returnsTo}</span> },
        { label: "Organization", value: data.organization },
        { label: "Your account", value: data.person.email ?? data.person.name ?? "" },
      ]} />
      <fieldset className="border-t px-5 py-4" disabled={busy !== null}>
        <legend className="sr-only">Permissions</legend>
        <p aria-hidden className="text-[12.5px] font-medium">It will be able to</p>
        <ul className="mt-2 space-y-3">
          {data.scopes.map(s => (
            <li key={s.scope}>
              <label className="flex items-start gap-3">
                <Checkbox className="mt-0.5" checked={chosen.includes(s.scope)} onCheckedChange={v => setChosen(c => v === true ? [...c, s.scope] : c.filter(x => x !== s.scope))} />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[13px] font-medium">{s.label}{s.writes ? <PencilLine aria-hidden className="h-3.5 w-3.5 text-muted-foreground" /> : <Eye aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />}</span>
                  <span className="block text-[12.5px] text-muted-foreground">{s.detail}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {data.refused.length > 0 && <p className="mt-3 text-[12px] text-muted-foreground">It also asked for this, which you can&apos;t give: {data.refused.join(", ")}.</p>}
      </fieldset>
      <div className="space-y-3 border-t px-5 py-4">
        {data.app.onThisComputer && <Callout tone="warn" title="This goes to a program on your computer">Any program on this computer could be using the name {data.app.name}. Continue only if you just started this from it.</Callout>}
        <p className="text-[12.5px] text-muted-foreground">Changes always wait for you to confirm them in DeltaPro. What the app reads is handled under its own terms. You can disconnect it any time in Connected apps.</p>
        <FormError>{error}</FormError>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={busy !== null} onClick={() => answer(false)}>{busy === "no" && <Busy />}Cancel</Button>
          <Button disabled={busy !== null || !chosen.length} onClick={() => answer(true)}>{busy === "yes" && <Busy />}Connect</Button>
        </div>
      </div>
    </Shell>
  );
}

function Authorize() {
  const query = useSearchParams().toString();
  const framed = useFramed();
  const { data, error } = useApi<Ask>(framed ? null : `/api/oauth/authorize?${query}`);
  if (framed) return <Shell><EmptyState icon={ShieldAlert} title="Open this in its own tab" description="Another site is showing this page. For your safety it only works on its own." /></Shell>;
  if (error) return <Shell><EmptyState icon={ShieldAlert} title="This app can't be connected" description={error.message} /></Shell>;
  if (!data) return <PageSkeleton />;
  if (data.status === "blocked") return <Blocked data={data} />;
  if (data.status === "invalid") return <Shell><EmptyState icon={ShieldAlert} title={`${data.app.name} can't be connected`} description={data.message} action={<Button asChild variant="outline"><a href={data.returnUrl}>Return to {data.app.returnsTo}</a></Button>} /></Shell>;
  return <Consent data={data} />;
}

export default function AuthorizePage() {
  return <React.Suspense fallback={<PageSkeleton />}><Authorize /></React.Suspense>;
}
