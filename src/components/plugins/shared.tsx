"use client";

import * as React from "react";
import { Blocks, CalendarDays, Fingerprint, KeyRound, ListChecks, Loader2, MessagesSquare, Unplug, UsersRound, type LucideIcon } from "lucide-react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/page";
import { cn } from "@/lib/utils";
import type { PluginStatus } from "./types";

const CATEGORY: Record<string, { icon: LucideIcon; color: string }> = {
  "Messaging": { icon: MessagesSquare, color: "hsl(var(--chart-1))" },
  "Calendar": { icon: CalendarDays, color: "hsl(var(--chart-2))" },
  "People and HR": { icon: UsersRound, color: "hsl(var(--chart-5))" },
  "Work tracking": { icon: ListChecks, color: "hsl(var(--chart-3))" },
  "Attendance devices": { icon: Fingerprint, color: "hsl(var(--chart-4))" },
  "Sign-in and accounts": { icon: KeyRound, color: "hsl(var(--chart-1))" },
  "Build your own": { icon: Blocks, color: "hsl(var(--chart-2))" },
};

/** A tile for the kind of plugin. We don't use other companies' logos. */
export function PluginIcon({ category, className }: { category: string; className?: string }) {
  const { icon: Icon, color } = CATEGORY[category] ?? { icon: Unplug, color: "hsl(var(--chart-1))" };
  return (
    <span aria-hidden className={cn("tint flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border", className)} style={{ "--c": color } as React.CSSProperties}>
      <Icon className="h-5 w-5" />
    </span>
  );
}

export function PluginStatusPill({ status }: { status: PluginStatus }) {
  if (status === "ACTIVE") return <StatusPill status="ACTIVE" label="On" />;
  if (status === "PAUSED") return <StatusPill status="OFFLINE" label="Paused" />;
  return <StatusPill status="REVIEW" label="Needs review" />;
}

const EVENTS: Record<string, string> = {
  "leave.requested": "Time off requested", "leave.approved": "Time off approved", "leave.rejected": "Time off declined", "leave.cancelled": "Time off cancelled",
  "attendance.clocked_in": "Someone clocks in", "attendance.clocked_out": "Someone clocks out", "attendance.auto_logged_out": "Someone is clocked out automatically",
  "attendance.regularization_requested": "Attendance correction requested", "attendance.regularization_decided": "Attendance correction decided",
  "rota.published": "Rota published", "rota.updated": "Rota changed", "rota.deleted": "Rota deleted",
  "task.created": "Task created", "task.updated": "Task edited", "task.status_changed": "Task moved", "task.commented": "Comment on a task",
  "user.created": "Person added", "user.updated": "Person's details changed", "user.deactivated": "Person deactivated", "integration.test": "Test",
};
export const eventLabel = (type: string) => EVENTS[type] ?? type;

export function FormError({ children, id }: { children?: React.ReactNode; id?: string }) {
  return children ? <p id={id} role="alert" className="text-[12.5px] text-destructive">{children}</p> : null;
}

export const Busy = () => <Loader2 aria-hidden className="h-4 w-4 animate-spin" />;

/** Asks before something that can't be undone. Stays open with the reason if it fails. */
export function ConfirmDialog({ title, action, onConfirm, onClose, children }: { title: string; action: string; onConfirm: () => Promise<void>; onClose: () => void; children: React.ReactNode }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try { await onConfirm(); } catch (e: any) { setError(e.message); setBusy(false); }
  };
  return (
    <AlertDialog open onOpenChange={o => !o && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>{title}</AlertDialogTitle><AlertDialogDescription>{children}</AlertDialogDescription></AlertDialogHeader>
        <FormError>{error}</FormError>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={run} disabled={busy}>{busy && <Busy />}{action}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** True when another site shows this page inside its own. Pages that give access must not work there. */
export function useFramed() {
  const [framed, setFramed] = React.useState(false);
  React.useEffect(() => setFramed(window.top !== window.self), []);
  return framed;
}
