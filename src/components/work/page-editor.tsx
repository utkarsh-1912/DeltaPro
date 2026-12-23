"use client";

import * as React from "react";
import { ArrowLeft, Check, Eye, FolderInput, Loader2, MoreHorizontal, Pencil, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Callout, FieldLabel, Segmented } from "@/components/page";
import { ApiError, api } from "@/components/use-api";
import { useRegion } from "@/components/region";
import { Markdown } from "@/components/work/markdown";
import { ConfirmDialog, FormError, messageOf } from "@/components/work/shared";

export type DocPage = { id: string; title: string; content: string | null; parentId: string | null; workspaceId: string; updatedAt: string; author: { id: string; name: string | null }; canEdit: boolean };
export type PageRef = { id: string; title: string; parentId: string | null; updatedAt: string };
/** Saves what is left. False means the text is still unsaved. */
export type EditorHandle = { flush: () => Promise<boolean> };

const TOP = "top";
const AUTOSAVE_MS = 1500;
type SaveState = "saved" | "dirty" | "saving" | "failed" | "conflict";

/** A page and everything below it, which it can't be moved into. */
function familyOf(id: string, pages: PageRef[]) {
  const family = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of pages) if (p.parentId && family.has(p.parentId) && !family.has(p.id)) { family.add(p.id); grew = true; }
  }
  return family;
}

function MoveDialog({ page, pages, onMove, onClose }: { page: DocPage; pages: PageRef[]; onMove: (parentId: string | null) => Promise<void>; onClose: () => void }) {
  const [parent, setParent] = React.useState(page.parentId ?? TOP);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const family = familyOf(page.id, pages);
  const move = async () => {
    setSaving(true);
    setError(null);
    try { await onMove(parent === TOP ? null : parent); onClose(); }
    catch (e) { setError(messageOf(e)); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>Move “{page.title}”</DialogTitle><DialogDescription>Its subpages move with it.</DialogDescription></DialogHeader>
        <div className="space-y-1.5"><FieldLabel htmlFor="mv-parent">Put it under</FieldLabel>
          <Select value={parent} onValueChange={setParent}><SelectTrigger id="mv-parent"><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-72"><SelectItem value={TOP}>Top of the workspace</SelectItem>{pages.filter(p => !family.has(p.id)).map(p => <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <FormError message={error} />
        <DialogFooter><Button variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button disabled={saving || parent === (page.parentId ?? TOP)} onClick={move}>{saving && <Loader2 className="animate-spin" />} Move page</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Reads and edits one page. Saves on its own shortly after typing stops, and only says "Saved" once the server has the text. */
export const PageEditor = React.forwardRef<EditorHandle, {
  page: DocPage; pages: PageRef[]; startEditing: boolean; onBack: () => void; onSaved: (p: DocPage) => void; onDeleted: () => void; onDirty: (dirty: boolean) => void;
}>(function PageEditor({ page, pages, startEditing, onBack, onSaved, onDeleted, onDirty }, ref) {
  const fmt = useRegion();
  const [mode, setMode] = React.useState<"read" | "edit">(startEditing && page.canEdit ? "edit" : "read");
  const [draft, setDraft] = React.useState({ title: page.title, content: page.content ?? "" });
  const [state, setState] = React.useState<SaveState>("saved");
  const [error, setError] = React.useState<string | null>(null);
  const [savedAt, setSavedAt] = React.useState(page.updatedAt);
  const [ask, setAsk] = React.useState<"delete" | "theirs" | "move" | null>(null);
  const latest = React.useRef(draft);
  const base = React.useRef({ title: page.title, content: page.content ?? "", updatedAt: page.updatedAt });
  const running = React.useRef<Promise<void> | null>(null);

  const isDirty = React.useCallback(() => latest.current.title.trim() !== base.current.title || latest.current.content !== base.current.content, []);
  const accept = React.useCallback((p: DocPage) => {
    base.current = { title: p.title, content: p.content ?? "", updatedAt: p.updatedAt };
    setSavedAt(p.updatedAt);
    onSaved(p);
  }, [onSaved]);

  const save = React.useCallback((): Promise<void> => {
    if (running.current) return running.current;
    if (!isDirty()) { setState("saved"); return Promise.resolve(); }
    const sent = { title: latest.current.title.trim(), content: latest.current.content };
    if (!sent.title) { setState("failed"); setError("Add a title. A page can’t be saved without one."); return Promise.resolve(); }
    setState("saving");
    setError(null);
    const work = (async () => {
      try {
        accept(await api<DocPage>(`/api/docs/pages/${page.id}`, {
          method: "PATCH",
          json: { ...(sent.title !== base.current.title ? { title: sent.title } : {}), ...(sent.content !== base.current.content ? { content: sent.content } : {}), baseUpdatedAt: base.current.updatedAt },
        }));
        setState(isDirty() ? "dirty" : "saved");
      } catch (e) {
        setState(e instanceof ApiError && e.status === 409 ? "conflict" : "failed");
        setError(e instanceof ApiError && e.status > 0 ? e.message : "Couldn’t reach the server. Your text is still here.");
      } finally { running.current = null; }
    })();
    running.current = work;
    return work;
  }, [accept, isDirty, page.id]);

  const edit = (change: Partial<typeof draft>) => {
    latest.current = { ...latest.current, ...change };
    setDraft(latest.current);
    setState(s => (s === "conflict" || s === "saving" ? s : isDirty() ? "dirty" : "saved"));
  };

  React.useEffect(() => {
    if (state !== "dirty") return;
    const t = setTimeout(save, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [state, draft, save]);

  const unsaved = state !== "saved";
  React.useEffect(() => { onDirty(unsaved); }, [unsaved, onDirty]);
  React.useEffect(() => () => onDirty(false), [onDirty]);
  // The browser's Back button can't be held up, so send whatever is left when the page closes.
  React.useEffect(() => () => { if (isDirty()) save(); }, [isDirty, save]);
  React.useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s" && page.canEdit) { e.preventDefault(); save(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save, page.canEdit]);

  React.useImperativeHandle(ref, () => ({
    flush: async () => {
      await running.current;
      if (isDirty() && state !== "conflict") await save();
      return !isDirty();
    },
  }), [isDirty, save, state]);

  const loadTheirs = async () => {
    const p = await api<DocPage>(`/api/docs/pages/${page.id}`);
    latest.current = { title: p.title, content: p.content ?? "" };
    setDraft(latest.current);
    accept(p);
    setState("saved");
    setError(null);
  };
  const keepMine = async () => {
    try {
      const p = await api<DocPage>(`/api/docs/pages/${page.id}`);
      base.current = { title: p.title, content: p.content ?? "", updatedAt: p.updatedAt };
      await save();
    } catch (e) { setError(messageOf(e)); }
  };
  const move = async (parentId: string | null) => {
    await running.current;
    if (isDirty()) throw new Error("Save your text first, then move the page.");
    accept(await api<DocPage>(`/api/docs/pages/${page.id}`, { method: "PATCH", json: { parentId, baseUpdatedAt: base.current.updatedAt } }));
  };

  const words = draft.content.trim() ? draft.content.trim().split(/\s+/).length : 0;
  const children = pages.filter(p => p.parentId === page.id).length;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Button variant="ghost" size="sm" className="lg:hidden" onClick={onBack}><ArrowLeft /> Pages</Button>
          {page.canEdit ? (
            <span role="status" className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
              {state === "saved" && <><Check className="h-3.5 w-3.5 text-success" /> Saved {fmt.ago(savedAt)}</>}
              {state === "dirty" && "Unsaved changes"}
              {state === "saving" && <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving</>}
              {(state === "failed" || state === "conflict") && <span className="flex items-center gap-1.5 text-destructive"><TriangleAlert className="h-3.5 w-3.5" /> Not saved</span>}
            </span>
          ) : <span className="text-[12.5px] text-muted-foreground">Only the author, the workspace owner or a manager can edit this page</span>}
          {state === "failed" && <Button size="sm" variant="outline" onClick={() => save()}>Try again</Button>}
        </div>
        {page.canEdit && (
          <div className="flex items-center gap-1.5">
            <Segmented value={mode} onChange={setMode} options={[{ value: "read", label: "Read", icon: Eye }, { value: "edit", label: "Edit", icon: Pencil }]} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Page actions"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setAsk("move")}><FolderInput className="h-4 w-4" /> Move page</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setAsk("delete")} className="text-destructive"><Trash2 className="h-4 w-4" /> Delete page</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>
      <article className="mx-auto w-full max-w-3xl flex-1 px-5 py-8">
        {error && state === "failed" && <Callout tone="danger" className="mb-5"><span role="alert">{error}</span></Callout>}
        {state === "conflict" && (
          <Callout tone="warn" icon={TriangleAlert} title="This page was changed by someone else" className="mb-5">
            <p role="alert">{error}</p>
            <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={keepMine}>Save mine over theirs</Button><Button size="sm" variant="outline" onClick={() => setAsk("theirs")}>Load their version</Button></div>
          </Callout>
        )}
        {mode === "edit" ? (
          <div className="space-y-4">
            <div className="space-y-1.5"><FieldLabel htmlFor="pg-title">Title</FieldLabel><Input id="pg-title" maxLength={200} value={draft.title} onChange={e => edit({ title: e.target.value })} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="pg-text">Text</FieldLabel><Textarea id="pg-text" autoFocus maxLength={200000} className="min-h-[55vh] text-[14px] leading-7" value={draft.content} onChange={e => edit({ content: e.target.value })} aria-describedby="pg-help" /></div>
            <p id="pg-help" className="text-[12.5px] text-muted-foreground"># Heading, - list, 1. list, **bold**, *italic*, `code`, &gt; quote, [link](https://example.com). Saves as you type, or press Ctrl+S.</p>
          </div>
        ) : (
          <>
            <h1 className="page-title break-words">{draft.title || page.title}</h1>
            <p className="mt-1.5 text-[12.5px] text-muted-foreground">Written by {page.author.name ?? "someone"}. Updated {fmt.moment(savedAt)}. {fmt.number(words)} {words === 1 ? "word" : "words"}.</p>
            <div className="mt-5">{draft.content.trim() ? <Markdown source={draft.content} /> : <p className="text-[13.5px] text-muted-foreground">This page is empty.{page.canEdit && <> <button type="button" className="text-primary underline underline-offset-4" onClick={() => setMode("edit")}>Write something</button></>}</p>}</div>
          </>
        )}
      </article>
      {ask === "move" && <MoveDialog page={page} pages={pages} onMove={move} onClose={() => setAsk(null)} />}
      {ask === "theirs" && <ConfirmDialog title="Load their version?" description="What you typed since the last save is lost. Copy it first if you want to keep it." action="Load their version" onConfirm={loadTheirs} onClose={() => setAsk(null)} />}
      {ask === "delete" && <ConfirmDialog title={`Delete “${page.title}”?`} description={`The page and its text are removed for everyone and can’t be brought back.${children ? ` Its ${children === 1 ? "subpage moves" : `${children} subpages move`} up a level.` : ""}`} action="Delete page" onConfirm={async () => { await api(`/api/docs/pages/${page.id}`, { method: "DELETE" }); onDeleted(); }} onClose={() => setAsk(null)} />}
    </div>
  );
});
