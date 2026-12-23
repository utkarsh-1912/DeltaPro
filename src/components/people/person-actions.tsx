"use client";

import * as React from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Download, Eraser, Loader2, MoreHorizontal, Pencil, UserCheck, UserRound, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ErasePersonDialog } from "@/components/erase-person-dialog";
import { api } from "@/components/use-api";
import { useToast } from "@/hooks/use-toast";
import { PersonDialog } from "./person-dialog";
import { displayName, type Person } from "./types";

/** The menu for one person. The server checks every action again. */
export function PersonActions({ person, onChanged, showProfileLink }: { person: Person; onChanged: () => void; showProfileLink?: boolean }) {
  const { toast } = useToast();
  const { data: session } = useSession();
  const role = session?.user?.role;
  const manages = role === "ADMIN" || role === "HR";
  const self = person.id === session?.user?.id;
  const [open, setOpen] = React.useState<"edit" | "deactivate" | "erase" | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  if (!manages && !showProfileLink) return null;
  const name = displayName(person);
  const done = () => { setOpen(null); onChanged(); };

  const deactivate = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/employees/${person.id}`, { method: "DELETE" });
      toast({ title: `${name} is deactivated` });
      done();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  const reactivate = async () => {
    try {
      await api(`/api/employees/${person.id}`, { method: "PATCH", json: { isActive: true } });
      toast({ title: `${name} can sign in again` });
      onChanged();
    } catch (e: any) { toast({ variant: "destructive", title: `${name} wasn’t reactivated`, description: e.message }); }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions for ${name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {showProfileLink && <DropdownMenuItem asChild><Link href={`/employees/${person.id}`}><UserRound className="mr-2 h-4 w-4" /> Open profile</Link></DropdownMenuItem>}
          {manages && !person.erasedAt && (
            <>
              <DropdownMenuItem onSelect={() => setOpen("edit")}><Pencil className="mr-2 h-4 w-4" /> Edit details</DropdownMenuItem>
              <DropdownMenuItem asChild><a href={`/api/privacy/export?userId=${person.id}`} download><Download className="mr-2 h-4 w-4" /> Download their data</a></DropdownMenuItem>
              {!self && <DropdownMenuSeparator />}
              {!self && person.isActive && <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => { setError(null); setOpen("deactivate"); }}><UserX className="mr-2 h-4 w-4" /> Deactivate</DropdownMenuItem>}
              {!self && !person.isActive && <DropdownMenuItem onSelect={reactivate}><UserCheck className="mr-2 h-4 w-4" /> Reactivate</DropdownMenuItem>}
              {!self && !person.isActive && role === "ADMIN" && <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setOpen("erase")}><Eraser className="mr-2 h-4 w-4" /> Erase personal data</DropdownMenuItem>}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {open === "edit" && <PersonDialog person={person} onClose={() => setOpen(null)} onSaved={done} />}
      {open === "erase" && <ErasePersonDialog person={person} onClose={() => setOpen(null)} onDone={done} />}
      <AlertDialog open={open === "deactivate"} onOpenChange={o => !o && !busy && setOpen(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate {name}?</AlertDialogTitle>
            <AlertDialogDescription>They are signed out, can’t sign in, and any connected apps lose access. Their history stays, and you can reactivate them later.</AlertDialogDescription>
          </AlertDialogHeader>
          {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={busy} onClick={deactivate}>{busy && <Loader2 className="animate-spin" />} Deactivate</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
