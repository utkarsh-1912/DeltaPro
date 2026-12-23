"use client";

import * as React from "react";
import { Loader2, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, FieldLabel, Panel, PersonAvatar, Segmented, Skeleton, Tag } from "@/components/page";
import { ShowMore, usePaged } from "@/components/paged";
import { api } from "@/components/use-api";
import { useRegion } from "@/components/region";
import { FormError, LoadError, PersonSelect, messageOf, personName, useMe, type Employee, type PersonLite } from "@/components/work/shared";

type Feedback = { id: string; fromId: string; toId: string; from: PersonLite; to: PersonLite; kind: "PRAISE" | "CONSTRUCTIVE"; visibility: "PRIVATE" | "PUBLIC"; body: string; createdAt: string };

export function FeedbackTab({ people }: { people: Employee[] }) {
  const me = useMe();
  const fmt = useRegion();
  const { toast } = useToast();
  const [view, setView] = React.useState<"all" | "to" | "from">("all");
  const list = usePaged<Feedback>(`/api/performance/feedback?view=${view}`);
  const [f, setF] = React.useState({ toId: null as string | null, body: "", kind: "PRAISE" as Feedback["kind"], shared: false });
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const isPublic = f.kind === "PRAISE" && f.shared;
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api("/api/performance/feedback", { method: "POST", json: { toId: f.toId, body: f.body.trim(), kind: f.kind, visibility: isPublic ? "PUBLIC" : "PRIVATE" } });
      setF({ toId: null, body: "", kind: "PRAISE", shared: false });
      toast({ title: "Feedback sent" });
      list.reload();
    } catch (err) { setError(messageOf(err)); }
    finally { setSaving(false); }
  };
  const rows = list.items;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
      <Panel title="Give feedback">
        <form onSubmit={send} className="space-y-4 p-4">
          <div className="space-y-1.5"><FieldLabel htmlFor="fb-to">To</FieldLabel><PersonSelect id="fb-to" value={f.toId} people={people.filter(p => p.id !== me.id && p.isActive !== false)} onChange={toId => setF({ ...f, toId })} placeholder="Choose a colleague" /></div>
          <Segmented value={f.kind} onChange={kind => setF({ ...f, kind })} options={[{ value: "PRAISE", label: "Praise" }, { value: "CONSTRUCTIVE", label: "Suggestion" }]} />
          <div className="space-y-1.5"><FieldLabel htmlFor="fb-body">Message</FieldLabel><Textarea id="fb-body" required minLength={3} maxLength={2000} rows={5} value={f.body} onChange={e => setF({ ...f, body: e.target.value })} placeholder="What happened, and why it mattered" /></div>
          {f.kind === "PRAISE" && <div className="flex items-center justify-between gap-4"><FieldLabel htmlFor="fb-public">Show to everyone</FieldLabel><Switch id="fb-public" checked={f.shared} onCheckedChange={shared => setF({ ...f, shared })} /></div>}
          <p className="text-[12.5px] text-muted-foreground">{isPublic ? "Everyone in the organization can read this, with your name on it." : "They, their manager and HR can read this, with your name on it."}</p>
          <FormError message={error} />
          <Button type="submit" className="w-full" disabled={!f.toId || f.body.trim().length < 3 || saving}>{saving && <Loader2 className="animate-spin" />} Send feedback</Button>
        </form>
      </Panel>
      {list.error ? <LoadError error={list.error} what="feedback" onRetry={list.reload} /> : (
        <Panel title="Feedback" actions={<Segmented size="sm" value={view} onChange={setView} options={[{ value: "all", label: "All" }, { value: "to", label: "To you" }, { value: "from", label: "From you" }]} />}>
          {list.loading && !rows.length ? <div className="p-4"><Skeleton className="h-40" /></div> : rows.length === 0 ? <EmptyState icon={MessageSquare} title="No feedback here yet" description="Tell a colleague about something specific they did." /> : (
            <ul className="divide-y">{rows.map(x => (
              <li key={x.id} className="flex gap-3 px-4 py-3">
                <PersonAvatar name={personName(x.from)} image={x.from.image} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px]"><span className="font-medium">{personName(x.from)}</span> to <span className="font-medium">{personName(x.to)}</span></p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-[13.5px]">{x.body}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground"><span title={fmt.moment(x.createdAt)}>{fmt.ago(x.createdAt)}</span><Tag>{x.kind === "PRAISE" ? "Praise" : "Suggestion"}</Tag>{x.visibility === "PRIVATE" && <Tag>Private</Tag>}</p>
                </div>
              </li>
            ))}</ul>
          )}
          <ShowMore list={list} />
        </Panel>
      )}
    </div>
  );
}
