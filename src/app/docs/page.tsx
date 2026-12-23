"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BookOpen, ChevronDown, ChevronRight, FileText, Loader2, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, FieldLabel, PageHeader, PageSkeleton, Skeleton } from "@/components/page";
import { api, useApi } from "@/components/use-api";
import { ConfirmDialog, FormError, LoadError, messageOf } from "@/components/work/shared";
import { PageEditor, type DocPage, type EditorHandle, type PageRef } from "@/components/work/page-editor";
import { cn } from "@/lib/utils";

type Workspace = { id: string; name: string; description: string | null; owner: { id: string; name: string | null }; pages: PageRef[] };
type Found = { id: string; title: string; excerpt: string; workspace: { id: string; name: string } };
type Node = PageRef & { children: Node[] };
const TOP = "top";

/** Pages nested under their parents. A page whose parent is missing, or caught in a loop, is listed at the top. */
function treeOf(pages: PageRef[]): Node[] {
  const seen = new Set<string>();
  const build = (p: PageRef): Node => { seen.add(p.id); return { ...p, children: pages.filter(c => c.parentId === p.id && !seen.has(c.id)).map(build) }; };
  const ids = new Set(pages.map(p => p.id));
  const roots = pages.filter(p => !p.parentId || !ids.has(p.parentId)).map(build);
  for (const p of pages) if (!seen.has(p.id)) roots.push(build(p));
  return roots;
}

function Tree({ nodes, openId, onOpen, onAdd, depth = 0 }: { nodes: Node[]; openId: string | null; onOpen: (id: string) => void; onAdd: (parentId: string) => void; depth?: number }) {
  const [closed, setClosed] = React.useState<string[]>([]);
  return (
    <ul className={cn(depth > 0 && "ml-3 border-l pl-1")}>
      {nodes.map(n => {
        const shut = closed.includes(n.id);
        return (
          <li key={n.id}>
            <div className={cn("group flex items-center gap-0.5 rounded-md pr-0.5", n.id === openId ? "bg-accent text-accent-foreground" : "hover:bg-muted")}>
              {n.children.length ? (
                <button type="button" aria-expanded={!shut} aria-label={`${shut ? "Show" : "Hide"} subpages of ${n.title}`} onClick={() => setClosed(shut ? closed.filter(x => x !== n.id) : [...closed, n.id])} className="flex h-7 w-6 shrink-0 items-center justify-center rounded text-muted-foreground">{shut ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}</button>
              ) : <span className="w-6 shrink-0" />}
              <button type="button" aria-current={n.id === openId ? "page" : undefined} onClick={() => onOpen(n.id)} className="min-w-0 flex-1 truncate py-1.5 text-left text-[13.5px]">{n.title}</button>
              <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0 lg:opacity-0 lg:focus-visible:opacity-100 lg:group-hover:opacity-100" aria-label={`Add a page under ${n.title}`} onClick={() => onAdd(n.id)}><Plus className="h-3.5 w-3.5" /></Button>
            </div>
            {n.children.length > 0 && !shut && <Tree nodes={n.children} openId={openId} onOpen={onOpen} onAdd={onAdd} depth={depth + 1} />}
          </li>
        );
      })}
    </ul>
  );
}

function NewWorkspace({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = React.useState({ name: "", description: "" });
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try { onSaved((await api<{ id: string }>("/api/docs/workspaces", { method: "POST", json: { name: f.name.trim(), description: f.description.trim() || null } })).id); }
    catch (err) { setError(messageOf(err)); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader><DialogTitle>New workspace</DialogTitle><DialogDescription>Everyone in your organization can read its pages.</DialogDescription></DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="ws-name">Name</FieldLabel><Input id="ws-name" required maxLength={100} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Employee handbook" /></div>
          <div className="space-y-1.5"><FieldLabel htmlFor="ws-desc">Description (optional)</FieldLabel><Textarea id="ws-desc" rows={2} maxLength={1000} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></div>
          <FormError message={error} />
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || !f.name.trim()}>{saving && <Loader2 className="animate-spin" />} Create workspace</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NewPage({ workspace, parentId, onClose, onSaved }: { workspace: Workspace; parentId: string | null; onClose: () => void; onSaved: (id: string) => void }) {
  const [title, setTitle] = React.useState("");
  const [parent, setParent] = React.useState(parentId ?? TOP);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try { onSaved((await api<{ id: string }>("/api/docs/pages", { method: "POST", json: { title: title.trim(), workspaceId: workspace.id, parentId: parent === TOP ? null : parent } })).id); }
    catch (err) { setError(messageOf(err)); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader><DialogTitle>New page</DialogTitle><DialogDescription>In {workspace.name}. You write the text next.</DialogDescription></DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="np-title">Title</FieldLabel><Input id="np-title" required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} placeholder="How to report a fault" /></div>
          <div className="space-y-1.5"><FieldLabel htmlFor="np-parent">Put it under</FieldLabel>
            <Select value={parent} onValueChange={setParent}><SelectTrigger id="np-parent"><SelectValue /></SelectTrigger><SelectContent className="max-h-72"><SelectItem value={TOP}>Top of the workspace</SelectItem>{workspace.pages.map(p => <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>)}</SelectContent></Select>
          </div>
          <FormError message={error} />
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || !title.trim()}>{saving && <Loader2 className="animate-spin" />} Create page</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function OpenPage({ id, startEditing, pages, handle, onBack, onSaved, onDeleted, onDirty }: { id: string; startEditing: boolean; pages: PageRef[]; handle: React.Ref<EditorHandle>; onBack: () => void; onSaved: (p: DocPage) => void; onDeleted: () => void; onDirty: (d: boolean) => void }) {
  const page = useApi<DocPage>(`/api/docs/pages/${id}`);
  if (page.error) return <div className="p-4"><LoadError error={page.error} what="this page" onRetry={page.reload} /><Button variant="ghost" className="mt-3 lg:hidden" onClick={onBack}>Back to pages</Button></div>;
  if (!page.data) return <div className="mx-auto w-full max-w-3xl space-y-4 px-5 py-10"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-48" /></div>;
  return <PageEditor ref={handle} page={page.data} pages={pages} startEditing={startEditing} onBack={onBack} onSaved={onSaved} onDeleted={onDeleted} onDirty={onDirty} />;
}

function DocsScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const list = useApi<Workspace[]>("/api/docs/workspaces");
  const [spaces, setSpaces] = React.useState<Workspace[] | null>(null);
  const [q, setQ] = React.useState("");
  const [term, setTerm] = React.useState("");
  const [dialog, setDialog] = React.useState<{ kind: "workspace" } | { kind: "page"; parentId: string | null } | null>(null);
  const [fresh, setFresh] = React.useState<string | null>(null);
  const [dirty, setDirty] = React.useState(false);
  const [leave, setLeave] = React.useState<(() => void) | null>(null);
  const editor = React.useRef<EditorHandle>(null);
  const found = useApi<Found[]>(term.length >= 2 ? `/api/docs/pages?q=${encodeURIComponent(term)}` : null);
  React.useEffect(() => { if (list.data) setSpaces(list.data); }, [list.data]);
  React.useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 250); return () => clearTimeout(t); }, [q]);

  const openId = params.get("page");
  const show = (next: { page?: string; workspace?: string }) => {
    const s = new URLSearchParams(next as Record<string, string>).toString();
    window.history.pushState(null, "", s ? `/docs?${s}` : "/docs");
  };

  /** Save what is left before going anywhere. If that fails, ask. */
  const guard = React.useCallback(async (go: () => void) => {
    if (!editor.current || (await editor.current.flush())) go();
    else setLeave(() => go);
  }, []);

  // Links elsewhere in the app don't reload the browser, so its own warning never appears for them.
  React.useEffect(() => {
    if (!dirty) return;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download") || a.origin !== window.location.origin || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      guard(() => router.push(a.pathname + a.search + a.hash));
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [dirty, guard, router]);

  const onSaved = React.useCallback((p: DocPage) => setSpaces(all => all && all.map(w => (w.id !== p.workspaceId ? w : { ...w, pages: w.pages.map(x => (x.id === p.id ? { id: p.id, title: p.title, parentId: p.parentId, updatedAt: p.updatedAt } : x)) }))), []);

  if (list.error) return <div className="space-y-5"><PageHeader title="Knowledge" /><LoadError error={list.error} what="your workspaces" onRetry={list.reload} /></div>;
  if (!spaces) return <PageSkeleton />;
  const space = spaces.find(w => w.pages.some(p => p.id === openId)) ?? spaces.find(w => w.id === params.get("workspace")) ?? spaces[0];
  const searching = term.length >= 2;

  return (
    <div className="space-y-5">
      <PageHeader title="Knowledge" description="Handbooks, how-tos and notes everyone in the organization can read." actions={<><Button variant="outline" onClick={() => guard(() => setDialog({ kind: "workspace" }))}><Plus /> New workspace</Button>{space && <Button onClick={() => guard(() => setDialog({ kind: "page", parentId: null }))}><Plus /> New page</Button>}</>} />
      {!space ? (
        <div className="surface"><EmptyState icon={BookOpen} title="No workspaces yet" description="A workspace holds related pages, such as a handbook or a team’s procedures." action={<Button onClick={() => setDialog({ kind: "workspace" })}><Plus /> New workspace</Button>} /></div>
      ) : (
        <div className="surface grid min-h-[60vh] overflow-hidden lg:grid-cols-[280px_minmax(0,1fr)]">
          <aside className={cn("space-y-3 border-b p-3 lg:block lg:border-b-0 lg:border-r", openId && "hidden")} aria-label="Pages">
            <div className="relative"><Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" /><Input aria-label="Search all pages" className="pl-8" placeholder="Search all pages" value={q} onChange={e => setQ(e.target.value)} /></div>
            {searching ? (
              found.error ? <FormError message={found.error.message} /> : !found.data ? <p className="px-2 text-[13px] text-muted-foreground">Searching</p>
                : found.data.length === 0 ? <p className="px-2 text-[13px] text-muted-foreground">No page contains “{term}”.</p>
                  : <ul className="space-y-0.5">{found.data.map(p => <li key={p.id}><button type="button" onClick={() => guard(() => show({ page: p.id }))} className={cn("w-full rounded-md px-2 py-2 text-left hover:bg-muted", p.id === openId && "bg-accent")}><span className="block truncate text-[13.5px] font-medium">{p.title}</span><span className="block text-[12px] text-muted-foreground">{p.workspace.name}</span>{p.excerpt && <span className="mt-0.5 line-clamp-2 break-words text-[12px] text-muted-foreground">{p.excerpt}</span>}</button></li>)}</ul>
            ) : (
              <>
                <Select value={space.id} onValueChange={id => guard(() => show({ workspace: id }))}>
                  <SelectTrigger aria-label="Workspace"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-72">{spaces.map(w => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent>
                </Select>
                {space.description && <p className="px-1 text-[12.5px] text-muted-foreground">{space.description}</p>}
                {space.pages.length ? <nav aria-label={`Pages in ${space.name}`}><Tree key={space.id} nodes={treeOf(space.pages)} openId={openId} onOpen={id => id !== openId && guard(() => show({ page: id }))} onAdd={parentId => guard(() => setDialog({ kind: "page", parentId }))} /></nav> : <p className="px-1 text-[13px] text-muted-foreground">No pages yet.</p>}
              </>
            )}
          </aside>
          <section className={cn("min-w-0 flex-col lg:flex", openId ? "flex" : "hidden")} aria-label="Page">
            {openId ? (
              <OpenPage key={openId} id={openId} startEditing={fresh === openId} pages={space.pages} handle={editor} onBack={() => guard(() => show({ workspace: space.id }))} onSaved={onSaved} onDirty={setDirty} onDeleted={() => { show({ workspace: space.id }); list.reload(); }} />
            ) : <EmptyState className="flex-1" icon={FileText} title={space.pages.length ? "Choose a page" : "Write the first page"} description={space.pages.length ? "Pick one from the list, or search all pages." : `${space.name} is empty.`} action={space.pages.length ? undefined : <Button onClick={() => setDialog({ kind: "page", parentId: null })}><Plus /> New page</Button>} />}
          </section>
        </div>
      )}
      {dialog?.kind === "workspace" && <NewWorkspace onClose={() => setDialog(null)} onSaved={id => { setDialog(null); show({ workspace: id }); list.reload(); }} />}
      {dialog?.kind === "page" && space && <NewPage workspace={space} parentId={dialog.parentId} onClose={() => setDialog(null)} onSaved={id => { setDialog(null); setFresh(id); show({ page: id }); list.reload(); }} />}
      {leave && <ConfirmDialog title="Leave without saving?" description="Your latest changes to this page couldn’t be saved. If you leave now they are lost." action="Leave and lose changes" onConfirm={() => leave()} onClose={() => setLeave(null)} />}
    </div>
  );
}

export default function DocsPage() {
  return <React.Suspense fallback={<PageSkeleton />}><DocsScreen /></React.Suspense>;
}
