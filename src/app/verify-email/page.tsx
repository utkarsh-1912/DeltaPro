"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { AuthCard, NewPasswordForm, useLinkToken } from "@/components/auth-panel";
import { api } from "@/components/use-api";
import { useToast } from "@/hooks/use-toast";

/** Reads the email in the link, for display only. The server checks the signature. */
function readEmail(token: string): string | null {
  try {
    const bytes = Uint8Array.from(atob(token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
    const email = JSON.parse(new TextDecoder().decode(bytes))?.email;
    return typeof email === "string" ? email : null;
  } catch {
    return null;
  }
}

export default function VerifyEmailPage() {
  const router = useRouter();
  const { toast } = useToast();
  const token = useLinkToken();
  if (token === undefined) return null;
  const email = token ? readEmail(token) : null;
  if (!token || !email) return <AuthCard title="This link doesn’t work"><p>It may have been cut off. <Link href="/signup" className="text-primary hover:underline">Sign up again</Link> to get a new one.</p></AuthCard>;
  const create = async (password: string) => {
    const { organization } = await api<{ organization: { name: string; created: boolean } }>("/api/auth/register/confirm", { method: "POST", json: { token, password } });
    toast({ title: organization.created ? `${organization.name} is ready` : `You joined ${organization.name}`, description: organization.created ? "You’re its first admin. Check the leave policies against your local law." : undefined });
    const session = await signIn("credentials", { redirect: false, email, password });
    router.push(session?.error ? "/login" : "/dashboard");
  };
  return <AuthCard title="Choose a password"><p>For <span className="break-all font-medium text-foreground">{email}</span></p><NewPasswordForm email={email} action="Create account" onSubmit={create} /></AuthCard>;
}
