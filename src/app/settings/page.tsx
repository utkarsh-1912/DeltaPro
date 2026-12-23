"use client";

import * as React from "react";
import Link from "next/link";
import { signIn, useSession } from "next-auth/react";
import { useTheme } from "next-themes";
import { Download, Loader2, Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { FieldLabel, PageHeader, Panel, Segmented } from "@/components/page";
import { api } from "@/components/use-api";
import { PushSettings } from "@/components/push";

function ProfileForm() {
  const { toast } = useToast();
  const { data: session, update } = useSession();
  const saved = session?.user?.name ?? "";
  const [name, setName] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const value = name ?? saved;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api("/api/me", { method: "PATCH", json: { name: value } });
      await update();
      setName(null);
      toast({ title: "Profile saved" });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Not saved", description: err.message });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Panel title="Profile" description="How colleagues see you.">
      <form onSubmit={submit} className="space-y-4 p-4">
        <div className="space-y-1.5"><FieldLabel htmlFor="p-name">Name</FieldLabel><Input id="p-name" autoComplete="name" required minLength={2} value={value} onChange={e => setName(e.target.value)} /></div>
        <div className="space-y-1.5">
          <FieldLabel htmlFor="p-email">Email</FieldLabel>
          <Input id="p-email" value={session?.user?.email ?? ""} disabled />
          <p className="text-[12px] text-muted-foreground">This is how you sign in. Ask HR if it needs to change.</p>
        </div>
        <div className="flex justify-end"><Button type="submit" disabled={saving || !value.trim() || value === saved}>{saving && <Loader2 className="animate-spin" />} Save</Button></div>
      </form>
    </Panel>
  );
}

function PasswordForm() {
  const { toast } = useToast();
  const { data: session } = useSession();
  const [f, setF] = React.useState({ current: "", next: "", confirm: "" });
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (f.next.length < 8) return setError("Use at least 8 characters.");
    if (f.next !== f.confirm) return setError("The new passwords don't match.");
    setSaving(true);
    try {
      await api("/api/me/password", { method: "POST", json: { currentPassword: f.current, newPassword: f.next } });
      // Changing the password ends every session, so open a new one here.
      await signIn("credentials", { redirect: false, email: session?.user?.email, password: f.next });
      setF({ current: "", next: "", confirm: "" });
      toast({ title: "Password changed", description: "Other devices are signed out within a few minutes." });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  const field = (id: keyof typeof f, label: string, autoComplete: string) => (
    <div className="space-y-1.5"><FieldLabel htmlFor={`pw-${id}`}>{label}</FieldLabel><Input id={`pw-${id}`} type="password" required autoComplete={autoComplete} value={f[id]} onChange={e => setF({ ...f, [id]: e.target.value })} /></div>
  );
  return (
    <Panel title="Password" description="If you only sign in with Google or Microsoft, use the reset link to add one.">
      <form onSubmit={submit} className="space-y-4 p-4">
        {field("current", "Current password", "current-password")}
        <div className="grid gap-4 sm:grid-cols-2">{field("next", "New password", "new-password")}{field("confirm", "Confirm new password", "new-password")}</div>
        {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
        <div className="flex items-center justify-between gap-3">
          <Link href="/forgot-password" className="text-[13px] text-primary hover:underline">Email me a reset link</Link>
          <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} Change password</Button>
        </div>
      </form>
    </Panel>
  );
}

function Appearance() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  return (
    <Panel title="Appearance" description="Applies to this device.">
      <div className="flex min-h-14 items-center justify-between gap-4 px-4 py-3">
        <p className="text-[13px]">Theme</p>
        {mounted && (
          <Segmented
            value={(theme as "light" | "dark" | "system") ?? "light"}
            onChange={setTheme}
            options={[{ value: "light", label: "Light", icon: Sun }, { value: "dark", label: "Dark", icon: Moon }, { value: "system", label: "System", icon: Monitor }]}
          />
        )}
      </div>
    </Panel>
  );
}

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader title="Settings" description="Your profile, password and preferences." />
      <ProfileForm />
      <PasswordForm />
      <Appearance />
      <PushSettings />
      <Panel title="Your data" description="Everything DeltaPro holds about you, including payslips, attendance and leave.">
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <p className="text-[13px] text-muted-foreground">The file has personal details, so keep it somewhere safe. Bank and tax numbers are left out.</p>
          <Button asChild variant="outline"><a href="/api/privacy/export"><Download /> Download</a></Button>
        </div>
      </Panel>
    </div>
  );
}
