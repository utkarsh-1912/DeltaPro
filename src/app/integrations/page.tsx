"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { AlertTriangle, Lock, Plus, Search, SearchX, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Callout, EmptyState, PageHeader, PageSkeleton, Tag } from "@/components/page";
import { useApi } from "@/components/use-api";
import { PrivatePluginDialog } from "@/components/plugins/private-plugin-dialog";
import { PluginIcon, PluginStatusPill } from "@/components/plugins/shared";
import { cn } from "@/lib/utils";
import type { PluginCard } from "@/components/plugins/types";

function Card({ p }: { p: PluginCard }) {
  return (
    <li>
      <Link href={`/integrations/${p.key}`} className="surface flex h-full flex-col gap-3 p-4 transition-colors hover:border-ring/50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25">
        <div className="flex items-start gap-3">
          <PluginIcon category={p.category} />
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[14px] font-medium">{p.name}</h3>
            <p className="truncate text-[12px] text-muted-foreground">{p.private ? `Private, by ${p.publisher}` : p.category}</p>
          </div>
          {p.status && <PluginStatusPill status={p.status} />}
        </div>
        <p className="line-clamp-2 text-[13px] text-muted-foreground">{p.summary}</p>
        {(p.unlinked || p.failing > 0 || p.requiredPlan) && (
          <div className="mt-auto flex flex-wrap gap-1.5">
            {p.unlinked && <Tag><ShieldAlert aria-hidden className="h-3 w-3" />In use, not agreed to yet</Tag>}
            {p.failing > 0 && <Tag><AlertTriangle aria-hidden className="h-3 w-3" />{p.failing} failed this week</Tag>}
            {p.requiredPlan && <Tag><Lock aria-hidden className="h-3 w-3" />{p.requiredPlan} plan</Tag>}
          </div>
        )}
      </Link>
    </li>
  );
}

const Grid = ({ title, plugins }: { title: string; plugins: PluginCard[] }) => plugins.length ? (
  <section className="space-y-3">
    <h2 className="section-title">{title} <span className="font-normal text-muted-foreground">{plugins.length}</span></h2>
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{plugins.map(p => <Card key={p.key} p={p} />)}</ul>
  </section>
) : null;

function Directory() {
  const oauthError = useSearchParams().get("oauth_error");
  const { data, error, reload } = useApi<{ plugins: PluginCard[] }>("/api/plugins");
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);

  if (error) return <Callout tone="danger" title="Couldn't load the plugins">{error.message} <button type="button" className="underline" onClick={reload}>Try again</button></Callout>;
  if (!data) return <PageSkeleton />;

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = data.plugins.filter(p => (!category || p.category === category) && words.every(w => `${p.name} ${p.summary} ${p.category} ${p.publisher}`.toLowerCase().includes(w)));
  const mine = shown.filter(p => p.status || p.unlinked), rest = shown.filter(p => !p.status && !p.unlinked);
  const categories = [...new Set(data.plugins.map(p => p.category))];
  const chip = (label: string, value: string | null) => (
    <button key={label} type="button" aria-pressed={category === value} onClick={() => setCategory(value)} className={cn("whitespace-nowrap rounded-md border px-2.5 py-1 text-[12.5px] transition-colors", category === value ? "border-primary/40 bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted")}>{label}</button>
  );
  return (
    <div className="space-y-6">
      {oauthError && <Callout tone="danger" title="Not connected">{oauthError}</Callout>}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
            <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label="Search plugins" placeholder="Search plugins" className="pl-8" value={query} onChange={e => setQuery(e.target.value)} />
          </div>
          <Button variant="outline" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Private plugin</Button>
        </div>
        <div role="group" aria-label="Category" className="flex gap-1.5 overflow-x-auto pb-1">{chip("All", null)}{categories.map(c => chip(c, c))}</div>
      </div>
      <Grid title="Installed" plugins={mine} />
      <Grid title={mine.length ? "More plugins" : "Plugins"} plugins={rest} />
      {!shown.length && <div className="surface"><EmptyState icon={SearchX} title="No plugin matches" description="Try another word, or connect anything that accepts JSON with Webhooks." action={<Button variant="outline" onClick={() => { setQuery(""); setCategory(null); }}>Show all</Button>} /></div>}
      {adding && <PrivatePluginDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

export default function IntegrationsPage() {
  const { data: session, status } = useSession();
  if (status === "loading") return <PageSkeleton />;
  if (session?.user?.role !== "ADMIN") return <div className="surface"><EmptyState icon={Lock} title="Only admins manage plugins" description="Ask an admin if you need DeltaPro connected to another tool." /></div>;
  return (
    <div className="space-y-6">
      <PageHeader title="Plugins" description={<>Connect DeltaPro to the tools you use. You see what each one can access before it&apos;s on. AI assistants are in <Link href="/connected-apps" className="text-primary hover:underline">Connected apps</Link>.</>} />
      <React.Suspense fallback={<PageSkeleton />}><Directory /></React.Suspense>
    </div>
  );
}
