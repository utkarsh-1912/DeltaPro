"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthCard, NewPasswordForm, useLinkToken } from "@/components/auth-panel";
import { api } from "@/components/use-api";
import { useToast } from "@/hooks/use-toast";

export default function ResetPasswordPage() {
  const router = useRouter();
  const { toast } = useToast();
  const token = useLinkToken();
  if (token === undefined) return null;
  if (!token) return <AuthCard title="This link doesn’t work"><p>It may have been cut off. <Link href="/forgot-password" className="text-primary hover:underline">Ask for a new one</Link>.</p></AuthCard>;
  const save = async (password: string) => {
    await api("/api/auth/password-reset", { method: "PUT", json: { token, password } });
    toast({ title: "Password changed", description: "Sign in with your new password." });
    router.push("/login");
  };
  return <AuthCard title="Choose a new password"><p>Other devices are signed out within a few minutes.</p><NewPasswordForm action="Save password" onSubmit={save} /></AuthCard>;
}
