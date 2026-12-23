import Link from "next/link";
import { ArrowRight, Eye, Scale, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

const PRINCIPLES = [
  { icon: Scale, title: "Fair by rule", body: "Rotas come from rules anyone can read, and the load on each person is shown, not guessed." },
  { icon: Eye, title: "Nothing hidden", body: "Drafts, edits, swaps and approvals leave a record, so people can see why something changed." },
  { icon: ShieldCheck, title: "Your data stays yours", body: "Each company’s data is kept apart, and people can download what is held about them." },
];

export default function AboutPage() {
  return (
    <div>
      <section className="border-b">
        <div className="mx-auto max-w-3xl px-5 py-20">
          <p className="text-[13px] font-medium text-primary">About</p>
          <h1 className="mt-2 text-[36px] font-semibold leading-tight tracking-[-0.03em]">Scheduling people shouldn’t cost a manager their weekend</h1>
          <p className="mt-5 text-[16px] leading-relaxed text-muted-foreground">
            DeltaPro is built around the rota, because that is where HR gets argued about. The rest of the working day sits around it: attendance, time off,
            pay, expenses and reviews, for teams in one building or in ten countries.
          </p>
          <p className="mt-4 text-[16px] leading-relaxed text-muted-foreground">
            It is built by DeltaLabs, part of <a href="https://utkristi-io.netlify.app" target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-4">Utkristi.io</a>.
          </p>
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-5 py-16">
        <h2 className="text-[22px] font-semibold tracking-[-0.02em]">What we hold to</h2>
        <div className="mt-6 grid gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-3">
          {PRINCIPLES.map(p => (
            <div key={p.title} className="bg-background p-6">
              <p.icon className="h-4 w-4 text-primary" />
              <h3 className="mt-4 text-[15px] font-semibold">{p.title}</h3>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">{p.body}</p>
            </div>
          ))}
        </div>
        <div className="mt-12 flex flex-wrap gap-2">
          <Button asChild size="lg"><Link href="/signup">Start free <ArrowRight /></Link></Button>
          <Button asChild size="lg" variant="outline"><Link href="/contact">Talk to us</Link></Button>
        </div>
      </section>
    </div>
  );
}
