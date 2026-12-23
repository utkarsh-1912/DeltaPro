"use client";

import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { Logo } from "@/components/brand";
import { PUBLIC_PAGES } from "@/lib/public-routes";

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === "unauthenticated") {
      // Allow access to public pages
      if (!PUBLIC_PAGES.includes(pathname)) {
        router.replace(`/login?from=${encodeURIComponent(pathname + window.location.search)}`);
      }
    }
  }, [status, router, pathname]);

  if (status === "loading" && !PUBLIC_PAGES.includes(pathname)) {
    return (
      <div role="status" className="flex h-screen w-full items-center justify-center">
        <Logo busy className="h-12 w-12" />
        <span className="sr-only">Signing you in</span>
      </div>
    );
  }

  return <>{children}</>;
}
