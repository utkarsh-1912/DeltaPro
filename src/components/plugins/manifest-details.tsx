"use client";

import * as React from "react";
import { ArrowRightLeft, Globe, ShieldCheck } from "lucide-react";
import { Panel, Tag } from "@/components/page";
import { eventLabel } from "./shared";
import type { ManifestView } from "./types";

const New = () => <Tag className="ml-1.5">New</Tag>;

/** What an admin agrees to: what the plugin can see and do, and where data goes. */
export function ManifestDetails({ plugin: p }: { plugin: ManifestView }) {
  return (
    <>
      <Panel title={<span className="flex items-center gap-2"><ShieldCheck aria-hidden className="h-4 w-4 text-muted-foreground" />What it can see and do</span>}>
        <ul className="divide-y">
          {p.permissions.map(x => (
            <li key={x.permission} className="px-4 py-3">
              <p className="text-[13px] font-medium">{x.label}{x.isNew && <New />}</p>
              <p className="mt-0.5 text-[12.5px] text-muted-foreground">{x.reason}</p>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title={<span className="flex items-center gap-2"><ArrowRightLeft aria-hidden className="h-4 w-4 text-muted-foreground" />Where data goes</span>}>
        <div className="space-y-4 px-4 py-3 text-[13px]">
          <ul className="list-disc space-y-1 pl-4 text-muted-foreground">{p.dataSent.map(d => <li key={d}>{d}</li>)}</ul>
          <div>
            <p className="text-[12.5px] font-medium">Addresses it calls</p>
            {!p.hosts.length && !p.hostNote && <p className="mt-1 text-muted-foreground">None. The other side calls DeltaPro.</p>}
            {p.hostNote && <p className="mt-1 text-muted-foreground">{p.hostNote}</p>}
            {p.hosts.length > 0 && (
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {p.hosts.map(h => <li key={h.host}><Tag><Globe aria-hidden className="h-3 w-3" />{h.host}</Tag>{h.isNew && <New />}</li>)}
              </ul>
            )}
          </div>
          {p.events.length > 0 && (
            <details>
              <summary className="cursor-pointer text-[12.5px] font-medium">Every field, event by event{p.events.some(e => e.isNew) && <New />}</summary>
              <ul className="mt-2 space-y-2">
                {p.events.map(e => (
                  <li key={e.type}>
                    <p>{eventLabel(e.type)}{e.isNew && <New />}</p>
                    <p className="break-words font-mono text-[12px] text-muted-foreground">{e.fields.join(", ")}</p>
                    {p.actions.filter(a => a.event === e.type).map(a => <p key={a.url} className="break-all font-mono text-[12px] text-muted-foreground">{a.method} {a.url}</p>)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </Panel>
    </>
  );
}
