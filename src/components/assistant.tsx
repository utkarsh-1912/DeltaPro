"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, ArrowUp, Loader2, ShieldCheck } from "lucide-react";
import { AskIcon } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { api } from "@/components/use-api";
import { cn } from "@/lib/utils";

type Row = { label: string; value: string; color?: string };
type Reply = { text: string; rows?: Row[]; link?: { href: string; label: string }; confirm?: { title: string; details: Row[]; button: string; token: string } };
type Turn = { id: number; from: "me"; text: string } | ({ id: number; from: "delta"; state?: "busy" | "done" | "cancelled"; error?: boolean } & Reply);

export const SUGGESTIONS = ["Who's on shift now?", "When am I working?", "How much leave do I have?", "Who's away next week?"];
const Ctx = React.createContext<{ open: (question?: string) => void }>({ open: () => {} });
export const useAssistant = () => React.useContext(Ctx);

function Rows({ rows }: { rows: Row[] }) {
  return (
    <dl className="mt-3 divide-y rounded-lg border">
      {rows.map((r, i) => (
        <div key={i} className="flex items-baseline justify-between gap-4 px-3 py-2 text-[13px]">
          <dt className="flex shrink-0 items-center gap-2 text-muted-foreground">{r.color && <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />}{r.label}</dt>
          <dd className="text-right">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Ask in plain words. Anything that would change data is shown first and waits for a yes. */
export function AssistantProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [shown, setShown] = React.useState(false);
  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [text, setText] = React.useState("");
  const [thinking, setThinking] = React.useState(false);
  const next = React.useRef(1);
  const end = React.useRef<HTMLDivElement>(null);
  const busy = React.useRef(false);

  const add = (t: Omit<Extract<Turn, { from: "me" }>, "id"> | Omit<Extract<Turn, { from: "delta" }>, "id">) => setTurns(all => [...all, { ...t, id: next.current++ } as Turn]);
  const send = React.useCallback(async (question: string) => {
    const q = question.trim();
    if (!q || busy.current) return;
    busy.current = true;
    setText("");
    add({ from: "me", text: q });
    setThinking(true);
    try {
      add({ from: "delta", ...(await api<Reply>("/api/assistant", { method: "POST", json: { text: q } })) });
    } catch (e: any) {
      add({ from: "delta", text: e.message, error: true });
    } finally {
      busy.current = false;
      setThinking(false);
    }
  }, []);
  const open = React.useCallback((q?: string) => { setShown(true); if (q) send(q); }, [send]);

  const settle = (id: number, state: "busy" | "done" | "cancelled" | undefined) => setTurns(all => all.map(t => (t.id === id && t.from === "delta" ? { ...t, state } : t)));
  const confirm = async (t: Extract<Turn, { from: "delta" }>) => {
    settle(t.id, "busy");
    try {
      const reply = await api<Reply>("/api/assistant/confirm", { method: "POST", json: { token: t.confirm!.token } });
      settle(t.id, "done");
      add({ from: "delta", ...reply });
    } catch (e: any) {
      settle(t.id, "cancelled");
      add({ from: "delta", text: e.message, error: true });
    }
  };

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => { if (e.key.toLowerCase() === "j" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); setShown(v => !v); } };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);
  React.useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [turns, thinking]);
  React.useEffect(() => { if (window.innerWidth < 768) setShown(false); }, [pathname]);

  return (
    <Ctx.Provider value={React.useMemo(() => ({ open }), [open])}>
      {children}
      <Sheet open={shown} onOpenChange={setShown}>
        <SheetContent className="flex w-full flex-col gap-0 border-l bg-popover p-0 sm:max-w-[420px]">
          <div className="border-b px-5 py-4 pr-12">
            <SheetTitle className="flex items-center gap-2 text-[15px]"><AskIcon className="h-4 w-4" /> Delta</SheetTitle>
            <SheetDescription className="mt-1 text-[12.5px]">Sees only what you can see. Asks before changing anything.</SheetDescription>
          </div>
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5" role="log" aria-live="polite">
            {turns.length === 0 && (
              <div className="space-y-2">
                <p className="text-[13px] text-muted-foreground">Try one of these, or type your own.</p>
                {[...SUGGESTIONS, "Take Friday off"].map(s => <button key={s} onClick={() => send(s)} className="flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-left text-[13.5px] transition-colors hover:border-ring/50 hover:bg-muted">{s}<ArrowRight className="h-3.5 w-3.5 text-subtle" /></button>)}
              </div>
            )}
            {turns.map(t => t.from === "me" ? (
              <p key={t.id} className="ml-10 w-fit max-w-full justify-self-end rounded-2xl rounded-br-md bg-accent px-3.5 py-2 text-[13.5px] text-accent-foreground [margin-inline-start:auto]">{t.text}</p>
            ) : (
              <div key={t.id} className="animate-rise text-[13.5px]">
                <p className={cn(t.error && "text-destructive")} role={t.error ? "alert" : undefined}>{t.text}</p>
                {t.rows && t.rows.length > 0 && <Rows rows={t.rows} />}
                {t.confirm && (
                  <div className="surface mt-3 p-3.5">
                    <p className="flex items-center gap-2 font-medium"><ShieldCheck className="h-4 w-4 text-info" />{t.confirm.title}</p>
                    <Rows rows={t.confirm.details} />
                    {t.state === "done" ? <p className="mt-3 text-[12.5px] text-success">Confirmed</p> : t.state === "cancelled" ? <p className="mt-3 text-[12.5px] text-muted-foreground">Not sent</p> : (
                      <div className="mt-3 flex justify-end gap-2">
                        <Button variant="ghost" size="sm" disabled={t.state === "busy"} onClick={() => settle(t.id, "cancelled")}>Don’t send</Button>
                        <Button size="sm" disabled={t.state === "busy"} onClick={() => confirm(t)}>{t.state === "busy" && <Loader2 className="animate-spin" />}{t.confirm.button}</Button>
                      </div>
                    )}
                  </div>
                )}
                {t.link && <Link href={t.link.href} className="mt-2.5 inline-flex items-center gap-1 text-[13px] text-primary hover:underline">{t.link.label} <ArrowRight className="h-3.5 w-3.5" /></Link>}
              </div>
            ))}
            {thinking && <p className="flex items-center gap-2 text-[13px] text-muted-foreground"><AskIcon busy className="h-4 w-4" /> Checking…</p>}
            <div ref={end} />
          </div>
          <form onSubmit={e => { e.preventDefault(); send(text); }} className="border-t p-3">
            <div className="flex items-center gap-2 rounded-xl border bg-background px-3 focus-within:border-ring">
              <input value={text} onChange={e => setText(e.target.value)} maxLength={300} aria-label="Ask Delta" placeholder="Ask, or say what you need" className="h-11 flex-1 bg-transparent text-[14px] outline-none placeholder:text-subtle" />
              <Button type="submit" size="icon" className="h-7 w-7" disabled={!text.trim() || thinking} aria-label="Send"><ArrowUp /></Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>
    </Ctx.Provider>
  );
}
