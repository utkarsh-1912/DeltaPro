"use client";

import * as React from "react";
import { useSession } from "next-auth/react";
import { Loader2, RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState } from "@/components/page";
import { UpgradeNotice, useApi, type ApiError } from "@/components/use-api";

export type PersonLite = { id: string; name: string | null; email?: string | null; image?: string | null };
export type Employee = PersonLite & { isActive?: boolean; managerId?: string | null };

export const personName = (p: { name?: string | null; email?: string | null } | null | undefined) => p?.name ?? p?.email ?? "Unnamed person";
/** Everyone the viewer may find, for choosing a person. The directory itself comes a page at a time. */
export const usePeople = (on = true) => useApi<Employee[]>(on ? "/api/employees/options" : null);
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

export function useMe() {
  const { data } = useSession();
  const role = data?.user?.role ?? "USER";
  return { id: data?.user?.id ?? "", role, isAdmin: role === "ADMIN", isHr: role === "ADMIN" || role === "HR", isManager: ["ADMIN", "HR", "PM"].includes(role) };
}

/** What a view shows when its data didn't load: the plan notice for 402, otherwise the reason and a retry. */
export function LoadError({ error, what, onRetry }: { error: ApiError; what: string; onRetry: () => void }) {
  const { isAdmin } = useMe();
  if (error.status === 402) return <UpgradeNotice error={error} isAdmin={isAdmin} />;
  return (
    <div className="surface" role="alert">
      <EmptyState icon={TriangleAlert} title={`Couldn’t load ${what}`} description={error.message} action={<Button variant="outline" onClick={onRetry}><RotateCcw /> Try again</Button>} />
    </div>
  );
}

export const FormError = ({ message }: { message: string | null }) => (message ? <p role="alert" className="text-[13px] text-destructive">{message}</p> : null);

/** Confirmation for something that can't be undone. Stays open with the reason when it fails. */
export function ConfirmDialog({ title, description, action, onConfirm, onClose }: { title: string; description: string; action: string; onConfirm: () => Promise<unknown> | void; onClose: () => void }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const run = async (e: React.MouseEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try { await onConfirm(); onClose(); }
    catch (err) { setError(messageOf(err)); setBusy(false); }
  };
  return (
    <AlertDialog open onOpenChange={o => !o && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>{title}</AlertDialogTitle><AlertDialogDescription>{description}</AlertDialogDescription></AlertDialogHeader>
        <FormError message={error} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={run} className="bg-none bg-destructive text-destructive-foreground hover:bg-destructive/90">{busy && <Loader2 className="animate-spin" />} {action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const NOBODY = "nobody";

/** Picks a person. Give `none` a label to allow nobody. */
export function PersonSelect({ id, value, onChange, people, none, label, disabled, placeholder = "Choose a person" }: {
  id?: string; value: string | null; onChange: (id: string | null) => void; people: PersonLite[]; none?: string; label?: string; disabled?: boolean; placeholder?: string;
}) {
  return (
    <Select value={value ?? (none ? NOBODY : "")} onValueChange={v => onChange(v === NOBODY ? null : v)} disabled={disabled}>
      <SelectTrigger id={id} aria-label={label}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent className="max-h-72">
        {none && <SelectItem value={NOBODY}>{none}</SelectItem>}
        {people.map(p => <SelectItem key={p.id} value={p.id}>{personName(p)}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/** Thin progress bar with its value for screen readers. */
export function Progress({ value, label, done }: { value: number; label: string; done?: boolean }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 overflow-hidden rounded-full bg-muted">
      <div className={done ? "h-full rounded-full bg-success" : "h-full rounded-full bg-primary"} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}
