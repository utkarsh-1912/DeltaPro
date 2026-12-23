"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CheckCircle2, Clock, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Callout, DescriptionList, EmptyState, PageSkeleton } from "@/components/page";
import { useRegion } from "@/components/region";
import { api, useApi } from "@/components/use-api";
import { Busy, FormError, useFramed } from "@/components/plugins/shared";

type Pending = {
  id: string; appName: string; appHost: string; state: "waiting" | "used" | "expired"; result: string | null; createdAt: string; expiresAt: string;
  summary: { title: string; confirmLabel: string; items: { label: string; value: string }[]; note?: string };
};

const Shell = ({ children }: { children: React.ReactNode }) => <div className="surface mx-auto my-6 w-full max-w-lg overflow-hidden">{children}</div>;
const Home = () => <Button asChild variant="outline"><Link href="/dashboard">Go to DeltaPro</Link></Button>;

function Decide({ pending: p, onDone }: { pending: Pending; onDone: (p: Pending) => void }) {
  const { moment } = useRegion();
  const [busy, setBusy] = React.useState<"yes" | "no" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const answer = async (confirm: boolean) => {
    setBusy(confirm ? "yes" : "no");
    setError(null);
    try { onDone(await api<Pending>(`/api/pending-actions/${p.id}`, { method: "POST", json: { confirm } })); }
    catch (e: any) {
      setError(e.message);
      // The answer was used up even if it failed, so there is nothing left to press.
      const now = await api<Pending>(`/api/pending-actions/${p.id}`).catch(() => null);
      if (now && now.state !== "waiting") onDone(now);
      setBusy(null);
    }
  };
  return (
    <Shell>
      <div className="space-y-1 border-b px-5 py-4">
        <h1 className="page-title">{p.summary.title}</h1>
        <p className="text-[13px] text-muted-foreground">{p.appName} ({p.appHost}) prepared this for you. Nothing has happened yet.</p>
      </div>
      <DescriptionList items={p.summary.items.map(i => ({ label: i.label, value: <span className="whitespace-pre-wrap">{i.value}</span> }))} />
      <div className="space-y-3 border-t px-5 py-4">
        {p.summary.note && <p className="text-[12.5px] text-muted-foreground">{p.summary.note}</p>}
        <Callout tone="warn">Check every line. If you didn&apos;t ask for this, dismiss it.</Callout>
        <FormError>{error}</FormError>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px] text-muted-foreground">Open until {moment(p.expiresAt, "time")}</p>
          <div className="flex gap-2">
            <Button variant="outline" disabled={busy !== null} onClick={() => answer(false)}>{busy === "no" && <Busy />}Dismiss</Button>
            <Button disabled={busy !== null} onClick={() => answer(true)}>{busy === "yes" && <Busy />}{p.summary.confirmLabel}</Button>
          </div>
        </div>
      </div>
    </Shell>
  );
}

export default function ConfirmPage() {
  const { id } = useParams<{ id: string }>();
  const framed = useFramed();
  const { data, error } = useApi<Pending>(framed ? null : `/api/pending-actions/${encodeURIComponent(id)}`);
  const [answered, setAnswered] = React.useState<Pending | null>(null);
  if (framed) return <Shell><EmptyState icon={ShieldAlert} title="Open this in its own tab" description="Another site is showing this page. For your safety it only works on its own." /></Shell>;
  if (error) return <Shell><EmptyState icon={ShieldAlert} title="Nothing to confirm" description={error.message} action={<Home />} /></Shell>;
  const p = answered ?? data;
  if (!p) return <PageSkeleton />;
  if (p.state === "expired") return <Shell><EmptyState icon={Clock} title="This expired" description={`Nothing was done. Ask ${p.appName} again if you still want it.`} action={<Home />} /></Shell>;
  if (p.state === "used") return <Shell><EmptyState icon={CheckCircle2} title={answered ? p.summary.title : "Already answered"} description={p.result ?? "This was already answered."} action={<Home />} /></Shell>;
  return <Decide pending={p} onDone={setAnswered} />;
}
