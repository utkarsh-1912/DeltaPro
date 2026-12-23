"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { FieldLabel } from "@/components/page";
import { api } from "@/components/use-api";

/** Permanently removes a former employee's personal data, after typing their email. */
export function ErasePersonDialog({ person, onClose, onDone }: { person: { id: string; name: string | null; email: string }; onClose: () => void; onDone: () => void }) {
  const { toast } = useToast();
  const [email, setEmail] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/privacy/erase", { method: "POST", json: { userId: person.id, confirmEmail: email } });
      toast({ title: "Personal data erased" });
      onDone();
    } catch (err: any) {
      setError(`Nothing was erased. ${err.message}`);
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Erase {person.name ?? person.email}’s personal data?</DialogTitle>
            <DialogDescription>Their name, contact details, bank details, documents, draft invoices, leave reasons and clock-in locations are deleted, and connected apps lose access. Payslips, sent invoices, tax numbers, expense receipts and hours worked stay for your records, under “Former employee”. This can’t be undone.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="erase-email">Type {person.email} to confirm</FieldLabel><Input id="erase-email" autoComplete="off" value={email} onChange={e => setEmail(e.target.value)} /></div>
          {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="destructive" disabled={busy || email.trim().toLowerCase() !== person.email.toLowerCase()}>{busy && <Loader2 className="animate-spin" />} Erase data</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
