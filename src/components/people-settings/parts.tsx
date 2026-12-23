"use client";

import * as React from "react";
import { ChevronDown, CircleAlert, Loader2 } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/page";
import { cn } from "@/lib/utils";

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

export function LoadError({ title, message, retry }: { title: string; message: string; retry: () => void }) {
  return <div className="surface"><EmptyState icon={CircleAlert} title={title} description={message} action={<Button variant="outline" onClick={retry}>Try again</Button>} /></div>;
}

export function FormError({ children }: { children: React.ReactNode }) {
  return children ? <p role="alert" className="text-[13px] text-destructive">{children}</p> : null;
}

/** Asks before something is lost, stays open while it happens and shows why if it fails. */
export function ConfirmDialog({ title, children, action, destructive = true, onConfirm, onClose }: { title: string; children: React.ReactNode; action: string; destructive?: boolean; onConfirm: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const confirm = async (e: React.MouseEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };
  return (
    <AlertDialog open onOpenChange={o => !o && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>{title}</AlertDialogTitle><AlertDialogDescription asChild><div>{children}</div></AlertDialogDescription></AlertDialogHeader>
        <FormError>{error}</FormError>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={confirm} className={cn(destructive && "bg-none bg-destructive text-destructive-foreground hover:bg-destructive/90")}>{busy && <Loader2 className="animate-spin" />} {action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The browser's own select, for long lists: type to jump, and a native picker on phones. */
export function NativeSelect({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <span className={cn("relative block", className)}>
      <select {...props} className="h-8 w-full appearance-none truncate rounded-md border border-input bg-background pl-2.5 pr-8 text-[13px] text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/15 disabled:cursor-not-allowed disabled:opacity-50">{children}</select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-2 h-4 w-4 opacity-50" />
    </span>
  );
}
