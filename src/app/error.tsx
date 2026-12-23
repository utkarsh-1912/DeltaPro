"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-[70vh] items-center justify-center px-5">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg border border-destructive/25 bg-destructive/10"><AlertTriangle className="h-[18px] w-[18px] text-destructive" /></div>
        <h1 className="mt-4 page-title">Something went wrong</h1>
        <p className="mt-2 text-[13.5px] text-muted-foreground">The page hit an unexpected error. Try again; if it keeps happening, send the reference below to your admin.</p>
        {error.digest && <p className="mt-3 inline-block rounded-md border bg-muted px-2 py-1 font-mono text-[12px] text-muted-foreground">Ref {error.digest}</p>}
        <div className="mt-5 flex justify-center gap-2">
          <Button onClick={() => reset()}><RotateCcw /> Try again</Button>
          <Button variant="outline" asChild><Link href="/dashboard">Go home</Link></Button>
        </div>
      </div>
    </div>
  );
}
