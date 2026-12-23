"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, Pin, PinOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ModuleIcon } from "@/components/module-icons";
import { cn } from "@/lib/utils";

type Item = { href: string; icon: string; label: string };
const STORE = "deltapro.tray";
const DEFAULT_PINS = ["/attendance", "/leave", "/rota"];

/** Icon tray in the top bar: every module as a mark, with the ones you pin on top. */
export function ModuleTray({ groups }: { groups: { title: string; items: Item[] }[] }) {
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState(false);
  const [pins, setPins] = React.useState<string[]>(DEFAULT_PINS);
  React.useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? "null");
      if (Array.isArray(saved)) setPins(saved.filter(x => typeof x === "string"));
    } catch { }
  }, []);
  const toggle = (href: string) =>
    setPins(p => {
      const next = p.includes(href) ? p.filter(x => x !== href) : [...p, href];
      try { localStorage.setItem(STORE, JSON.stringify(next)); } catch { }
      return next;
    });
  const all = groups.flatMap(g => g.items);
  // Untitled groups (Home) always sit first in the pinned row instead of taking one of their own.
  const fixed = groups.filter(g => !g.title).flatMap(g => g.items);
  const pinned = [...fixed, ...pins.map(h => all.find(i => i.href === h)).filter((i): i is Item => !!i && !fixed.includes(i))];
  const titled = groups.filter(g => g.title);

  const tile = "group relative flex h-[82px] w-full flex-col items-center justify-center gap-2 rounded-lg px-1 text-center text-[11.5px] leading-tight transition-colors hover:bg-muted focus-visible:bg-muted";
  const Tile = (i: Item) => {
    const inner = <><ModuleIcon name={i.icon} className="h-7 w-7 transition-transform duration-200 group-hover:scale-110" /><span className="line-clamp-2 w-full text-balance">{i.label}</span></>;
    const on = pins.includes(i.href);
    return editing ? (
      <button type="button" className={cn(tile, on && "bg-accent")} aria-pressed={on} aria-label={`${on ? "Unpin" : "Pin"} ${i.label}`} onClick={() => toggle(i.href)}>
        {inner}
        <span className="absolute right-1.5 top-1.5 text-muted-foreground">{on ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}</span>
      </button>
    ) : (
      <Link href={i.href} onClick={() => setOpen(false)} aria-current={pathname === i.href ? "page" : undefined} className={cn(tile, pathname === i.href && "bg-muted font-medium")}>{inner}</Link>
    );
  };

  return (
    <Popover open={open} onOpenChange={o => { setOpen(o); if (!o) setEditing(false); }}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="All modules" title="All modules"><LayoutGrid className="h-4 w-4" /></Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(384px,calc(100vw-24px))] p-0">
        <div className="flex items-center justify-between border-b px-3.5 py-2">
          <p className="text-[13.5px] font-semibold">Modules</p>
          <Button variant="ghost" size="sm" aria-pressed={editing} onClick={() => setEditing(e => !e)}>{editing ? "Done" : "Edit pins"}</Button>
        </div>
        <div className="max-h-[min(560px,72vh)] overflow-y-auto p-2">
          {[...(pinned.length && !editing ? [{ title: "Pinned", items: pinned }] : []), ...titled].map((g, gi) => (
            <section key={g.title} aria-label={g.title} className={cn(gi > 0 && "mt-2")}>
              <h3 className="px-2 py-1 text-[11.5px] font-medium text-muted-foreground">{g.title}</h3>
              <ul className="grid grid-cols-4 gap-1">{g.items.map(i => <li key={i.href}>{Tile(i)}</li>)}</ul>
            </section>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
