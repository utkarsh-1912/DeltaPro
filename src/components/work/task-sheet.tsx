"use client";

import * as React from "react";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { FieldLabel, PersonAvatar, Skeleton } from "@/components/page";
import { ApiError, api, useApi } from "@/components/use-api";
import { useRegion } from "@/components/region";
import { ConfirmDialog, FormError, LoadError, PersonSelect, messageOf, personName, type Employee, type PersonLite } from "@/components/work/shared";
import { Choice, KINDS, PRIORITIES, STATUSES, type Task, type TaskFields } from "@/components/work/tasks";

type Comment = { id: string; content: string; createdAt: string; user: PersonLite };
type FullTask = Task & { taskComments: Comment[]; canDelete: boolean };

/** One task: its text, its fields (each saved on its own) and its comments. */
export function TaskSheet({ id, people, onClose, onChanged, onDeleted }: { id: string; people: Employee[]; onClose: () => void; onChanged: (t: Partial<Task> & { id: string }) => void; onDeleted: (id: string) => void }) {
  const fmt = useRegion();
  const loaded = useApi<FullTask>(`/api/tasks/${id}`);
  const [task, setTask] = React.useState<FullTask | null>(null);
  const [draft, setDraft] = React.useState<{ title: string; description: string } | null>(null);
  const [comment, setComment] = React.useState("");
  const [busy, setBusy] = React.useState<"text" | "field" | "comment" | null>(null);
  const [error, setError] = React.useState<{ where: "text" | "field" | "comment"; message: string; stale?: boolean } | null>(null);
  const [ask, setAsk] = React.useState<"delete" | "discard" | null>(null);
  React.useEffect(() => { if (loaded.data) setTask(loaded.data); }, [loaded.data]);

  const textDirty = !!draft && !!task && (draft.title !== task.title || draft.description !== (task.description ?? ""));
  const close = () => (textDirty || comment.trim() ? setAsk("discard") : onClose());

  const save = async (where: "text" | "field", fields: TaskFields, base?: { title?: string; description?: string | null }) => {
    setBusy(where);
    setError(null);
    try {
      const saved = await api<Task>(`/api/tasks/${id}`, { method: "PATCH", json: { ...fields, base } });
      setTask(t => t && { ...t, ...saved });
      onChanged(saved);
      if (where === "text") setDraft(null);
    } catch (e) { setError({ where, message: messageOf(e), stale: e instanceof ApiError && e.status === 409 }); }
    finally { setBusy(null); }
  };
  const saveText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft || !task) return;
    const fields: TaskFields = {}, base: { title?: string; description?: string | null } = {};
    if (draft.title.trim() !== task.title) { fields.title = draft.title.trim(); base.title = task.title; }
    if (draft.description !== (task.description ?? "")) { fields.description = draft.description || null; base.description = task.description; }
    if (Object.keys(fields).length) save("text", fields, base);
    else setDraft(null);
  };
  const post = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!comment.trim()) return;
    setBusy("comment");
    setError(null);
    try {
      const c = await api<Comment>(`/api/tasks/${id}/comments`, { method: "POST", json: { content: comment } });
      setComment("");
      setTask(t => t && { ...t, taskComments: [c, ...t.taskComments] });
      onChanged({ id, _count: { taskComments: (task?.taskComments.length ?? 0) + 1 } });
    } catch (err) { setError({ where: "comment", message: messageOf(err) }); }
    finally { setBusy(null); }
  };
  const problem = (where: string) => (error?.where === where ? error.message : null);

  return (
    <Sheet open onOpenChange={o => !o && close()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        {!task ? (
          <>
            <SheetHeader><SheetTitle className="sr-only">Task</SheetTitle><SheetDescription className="sr-only">Task details</SheetDescription></SheetHeader>
            {loaded.error ? <div className="mt-6"><LoadError error={loaded.error} what="this task" onRetry={loaded.reload} /></div> : <div className="mt-6 space-y-3"><Skeleton className="h-6 w-2/3" /><Skeleton className="h-32" /></div>}
          </>
        ) : (
          <div className="space-y-6">
            <SheetHeader className="space-y-1 pr-8 text-left">
              <SheetDescription><span className="font-mono">{task.key}</span> · {task.project.name}</SheetDescription>
              {draft ? <SheetTitle className="sr-only">Edit {task.key}</SheetTitle> : <SheetTitle className="text-[18px] leading-snug">{task.title}</SheetTitle>}
            </SheetHeader>

            {draft ? (
              <form onSubmit={saveText} className="space-y-3">
                <div className="space-y-1.5"><FieldLabel htmlFor="ts-title">Title</FieldLabel><Input id="ts-title" required maxLength={300} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></div>
                <div className="space-y-1.5"><FieldLabel htmlFor="ts-desc">Description</FieldLabel><Textarea id="ts-desc" rows={8} maxLength={20000} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} /></div>
                <FormError message={problem("text")} />
                <div className="flex gap-2">
                  <Button type="submit" disabled={busy === "text" || !draft.title.trim()}>{busy === "text" && <Loader2 className="animate-spin" />} Save text</Button>
                  <Button type="button" variant="ghost" disabled={busy === "text"} onClick={() => { setDraft(null); setError(null); if (error?.stale) loaded.reload(); }}>{error?.stale ? "Discard mine and reload" : "Cancel"}</Button>
                </div>
              </form>
            ) : (
              <div className="space-y-3">
                <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed">{task.description || <span className="text-muted-foreground">No description.</span>}</p>
                <Button size="sm" variant="outline" onClick={() => { setError(null); setDraft({ title: task.title, description: task.description ?? "" }); }}><Pencil /> Edit text</Button>
              </div>
            )}

            <div className="space-y-3 border-t pt-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5"><FieldLabel htmlFor="ts-status">Status</FieldLabel><Choice id="ts-status" value={task.status} options={STATUSES} disabled={busy === "field"} onChange={status => save("field", { status })} /></div>
                <div className="space-y-1.5"><FieldLabel htmlFor="ts-who">Assignee</FieldLabel><PersonSelect id="ts-who" value={task.assigneeId} people={people} none="Nobody" disabled={busy === "field"} onChange={assigneeId => save("field", { assigneeId })} /></div>
                <div className="space-y-1.5"><FieldLabel htmlFor="ts-pri">Priority</FieldLabel><Choice id="ts-pri" value={task.priority} options={PRIORITIES} disabled={busy === "field"} onChange={priority => save("field", { priority })} /></div>
                <div className="space-y-1.5"><FieldLabel htmlFor="ts-due">Due</FieldLabel><Input key={task.dueDate ?? "none"} id="ts-due" type="date" disabled={busy === "field"} defaultValue={task.dueDate?.slice(0, 10) ?? ""} onBlur={e => { const v = e.target.value || null; if (e.target.validity.valid && v !== (task.dueDate?.slice(0, 10) ?? null)) save("field", { dueDate: v }); }} /></div>
                <div className="space-y-1.5"><FieldLabel htmlFor="ts-kind">Type</FieldLabel><Choice id="ts-kind" value={task.type} options={KINDS} disabled={busy === "field"} onChange={type => save("field", { type })} /></div>
              </div>
              <FormError message={problem("field")} />
              <p className="text-[12px] text-muted-foreground">Created by {personName(task.reporter)} on {fmt.moment(task.createdAt, "date")}. Updated {fmt.ago(task.updatedAt)}.</p>
            </div>

            <section className="space-y-3 border-t pt-5" aria-label="Comments">
              <h3 className="section-title">Comments</h3>
              <form onSubmit={post} className="space-y-2">
                <Textarea aria-label="Write a comment" rows={3} maxLength={10000} value={comment} onChange={e => setComment(e.target.value)} placeholder="Write a comment" />
                <FormError message={problem("comment")} />
                <Button type="submit" size="sm" disabled={busy === "comment" || !comment.trim()}>{busy === "comment" && <Loader2 className="animate-spin" />} Post comment</Button>
              </form>
              <ul className="space-y-4">
                {task.taskComments.map(c => (
                  <li key={c.id} className="flex gap-3">
                    <PersonAvatar name={personName(c.user)} image={c.user.image} size="sm" />
                    <div className="min-w-0 flex-1"><p className="text-[12.5px]"><span className="font-medium">{personName(c.user)}</span> <span className="text-muted-foreground" title={fmt.moment(c.createdAt)}>{fmt.ago(c.createdAt)}</span></p><p className="mt-0.5 whitespace-pre-wrap break-words text-[13.5px]">{c.content}</p></div>
                  </li>
                ))}
              </ul>
            </section>

            {task.canDelete && <div className="border-t pt-5"><Button variant="outline" size="sm" onClick={() => setAsk("delete")}><Trash2 /> Delete task</Button></div>}
          </div>
        )}
        {ask === "delete" && task && <ConfirmDialog title={`Delete ${task.key}?`} description={`The task and its ${task.taskComments.length === 1 ? "comment" : `${task.taskComments.length} comments`} are removed for everyone. This can’t be undone.`} action="Delete task" onClose={() => setAsk(null)} onConfirm={async () => { await api(`/api/tasks/${id}`, { method: "DELETE" }); onDeleted(id); }} />}
        {ask === "discard" && <ConfirmDialog title="Close without saving?" description="What you typed on this task hasn’t been saved and will be lost." action="Discard text" onClose={() => setAsk(null)} onConfirm={onClose} />}
      </SheetContent>
    </Sheet>
  );
}
