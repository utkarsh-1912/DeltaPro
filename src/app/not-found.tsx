import Link from "next/link";
import { ArrowLeft, Compass } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-5">
      <div className="max-w-sm text-center">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg border bg-muted/60"><Compass className="h-[18px] w-[18px] text-muted-foreground" /></div>
        <p className="mt-4 text-[12px] font-medium text-muted-foreground">Error 404</p>
        <h1 className="mt-1 page-title">This page doesn’t exist</h1>
        <p className="mt-2 text-[13.5px] text-muted-foreground">The link may be old, or the page moved. Use search (Ctrl K) to find what you need.</p>
        <Button asChild className="mt-5"><Link href="/dashboard"><ArrowLeft /> Back to home</Link></Button>
      </div>
    </div>
  );
}
