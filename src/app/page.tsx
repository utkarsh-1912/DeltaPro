"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowRight, CalendarCheck2, Check, LineChart, Lock, Repeat, ShieldCheck, Users } from "lucide-react";
import { AskIcon } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Globe } from "@/components/globe";
import { ModuleIcon } from "@/components/module-icons";
import { ModuleArt } from "@/components/landing-art";
import { ShiftDial } from "@/components/shift-dial";
import { WorldStrip } from "@/components/world-strip";

const MODULES = [
  { icon: "attendance", title: "Attendance", body: "Clock in from anywhere you allow, with worked hours beside planned hours in each person’s own timezone." },
  { icon: "timeoff", title: "Time off", body: "Your own leave policies, with different rules per country and local holidays counted correctly." },
  { icon: "rota", title: "Shift scheduling", body: "Fair rotations for any working week, checked against the hours and rest limits you set." },
  { icon: "payroll", title: "Payroll", body: "Runs per country and currency. India’s deductions are calculated; elsewhere you enter your own and export." },
  { icon: "invoices", title: "Contractors", body: "Contractors send invoices in their currency. You approve them and keep the record." },
  { icon: "performance", title: "Performance", body: "Goals with key results, review cycles and peer feedback." },
];

const CONNECTORS = ["Slack", "Microsoft Teams", "Google Calendar", "Outlook", "Zoho People", "Jira", "GitHub", "Email", "Webhooks", "SCIM", "HR system sync", "AI assistants (MCP)"];

const PLANS = [
  { name: "Starter", price: "Free", note: "Up to 10 people", items: ["Attendance and time off", "Shift scheduling", "Projects and tasks"] },
  { name: "Growth", price: "Contact us", note: "Up to 200 people", items: ["Everything in Starter", "Payroll and contractor invoices", "Expenses, assets, onboarding", "Slack, Teams and calendar plugins"], featured: true },
  { name: "Enterprise", price: "Contact us", note: "Unlimited people", items: ["Everything in Growth", "Performance and reviews", "SCIM, HR sync, Jira, GitHub", "Audit log"] },
];

const SAMPLE = [
  { id: "m", name: "Morning", color: "#8b7bff", start: 360, length: 480, on: 6 },
  { id: "e", name: "Evening", color: "#22d3ee", start: 840, length: 480, on: 4 },
  { id: "n", name: "Night", color: "#ffb020", start: 1320, length: 480, on: 2 },
];

/** Hero: the product's own dial, on sample shifts, at the visitor's local time. */
function HeroDial() {
  const [minute, setMinute] = React.useState(615);
  React.useEffect(() => {
    const set = () => { const d = new Date(); setMinute(d.getHours() * 60 + d.getMinutes()); };
    set();
    const t = setInterval(set, 30_000);
    return () => clearInterval(t);
  }, []);
  const now = SAMPLE.find(s => (minute >= s.start && minute < s.start + s.length) || minute + 1440 < s.start + s.length) ?? SAMPLE[0];
  return (
    <div className="surface-raised grid items-center gap-8 p-6 text-left sm:p-9 md:grid-cols-[minmax(260px,340px)_1fr]">
      <ShiftDial minute={minute} label="on shift" value={now.on} shifts={SAMPLE} />
      <ul className="space-y-3 text-[14px]">
        <li className="rounded-xl border p-4"><p className="font-medium">Mateo can’t make tonight</p><p className="mt-1 text-[13px] text-muted-foreground">Amara is free and rested. Jonas is ruled out: only 8 h rest before his next shift.</p></li>
        <li className="rounded-xl border p-4"><p className="font-medium">“Take Friday off”</p><p className="mt-1 text-[13px] text-muted-foreground">Delta shows you the request first, then sends it when you say yes.</p></li>
        <li className="rounded-xl border p-4"><p className="font-medium">Next rota ready to preview</p><p className="mt-1 text-[13px] text-muted-foreground">Every shift staffed, nobody on back-to-back nights.</p></li>
      </ul>
    </div>
  );
}

export default function LandingPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  React.useEffect(() => {
    if (status === "authenticated" && session?.user) router.push("/dashboard");
  }, [status, session, router]);

  // Tells the card under the pointer where the light should fall.
  const light = (e: React.PointerEvent) => {
    const card = (e.target as Element).closest<HTMLElement>(".lit");
    if (!card) return;
    const box = card.getBoundingClientRect();
    card.style.setProperty("--x", `${e.clientX - box.x}px`);
    card.style.setProperty("--y", `${e.clientY - box.y}px`);
  };

  return (
    <div onPointerMove={light}>
      <section className="relative overflow-hidden border-b">
        <div aria-hidden className="aurora" />
        <div className="relative mx-auto max-w-6xl px-5 pb-16 pt-14 sm:pt-16">
          <div className="grid items-center gap-x-6 gap-y-4 lg:grid-cols-[1.05fr_1fr]">
          <div className="animate-rise relative z-10 text-center lg:text-left">
            <Link href="/#scheduling" className="inline-flex items-center gap-2 rounded-full border bg-background px-3 py-1 text-[12.5px] text-muted-foreground shadow-[0_1px_2px_hsl(var(--shadow-color)/.05)] hover:text-foreground">
              <ModuleIcon name="cover" className="h-4 w-4" /> New: find cover in seconds when someone calls out <ArrowRight className="h-3 w-3" />
            </Link>
            <h1 className="mt-6 text-[40px] font-semibold leading-[1.05] tracking-[-0.055em] sm:text-[62px]">Run your team in <span className="glow-text">every timezone</span></h1>
            <p className="mx-auto mt-5 max-w-xl text-[16px] lg:mx-0 leading-relaxed text-muted-foreground">People, pay and shifts in one place, with each country’s currency, holidays and working week. Connected to the tools you already use, and to your AI assistant.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-2 lg:justify-start">
              <Button asChild size="lg"><Link href="/signup">Start free <ArrowRight /></Link></Button>
              <Button asChild size="lg" variant="outline"><Link href="/contact">Book a demo</Link></Button>
            </div>
            <p className="mt-3 text-[12.5px] text-muted-foreground">Free for up to 10 people. No card needed.</p>
          </div>
          <div className="animate-rise mx-auto w-full max-w-[540px]">
            <Globe />
            <p className="mt-1 text-center text-[12.5px] text-muted-foreground">Daylight right now. Bright cities are in working hours. Drag to turn.</p>
          </div>
          </div>
          <div className="reveal mx-auto mt-14 max-w-4xl">
            <HeroDial />
          </div>
        </div>
      </section>

      <section id="product" className="mx-auto max-w-6xl px-5 py-20">
        <div className="reveal max-w-2xl">
          <p className="text-[13px] font-medium text-primary">Product</p>
          <h2 className="mt-2 text-[30px] font-semibold leading-tight tracking-[-0.025em]">One system for the whole employee day</h2>
          <p className="mt-3 text-[15px] text-muted-foreground">Every module shares the same people, teams and approvals, so a leave request blocks the rota and an approved expense lands in the next payslip.</p>
        </div>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map(m => (
            <div key={m.title} className="art-card lit surface p-6">
              <ModuleArt name={m.icon} />
              <h3 className="mt-6 text-[15px] font-semibold">{m.title}</h3>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">{m.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="global" className="border-t">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 lg:grid-cols-[1fr_1.3fr] lg:items-center">
          <div className="reveal">
            <p className="text-[13px] font-medium text-primary">Global by default</p>
            <h2 className="mt-2 text-[30px] font-semibold leading-tight tracking-[-0.025em]">Friday is a weekend somewhere on your team</h2>
            <p className="mt-3 text-[15px] text-muted-foreground">Every location has its own country, legal entity, currency, timezone and working week. Leave, rotas and pay follow the person, not head office.</p>
          </div>
          <div className="reveal"><WorldStrip /></div>
        </div>
      </section>

      <section id="scheduling" className="border-y bg-canvas">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 lg:grid-cols-2 lg:items-center">
          <div className="reveal">
            <p className="text-[13px] font-medium text-primary">Shift scheduling</p>
            <h2 className="mt-2 text-[30px] font-semibold leading-tight tracking-[-0.025em]">Rotas people agree are fair</h2>
            <p className="mt-3 text-[15px] text-muted-foreground">The engine runs on the server with rules you can read. Preview a rota, try another arrangement, save it as a draft, then publish to notify the team and update their calendars.</p>
            <ul className="mt-6 space-y-2.5 text-[14px]">
              {["Everyone moves forward through shifts in order", "No two extreme shifts in a row", "Minimum and maximum staffing per shift", "Approved leave and fixed shifts respected", "Weekend cover continues where the last rota stopped"].map(t => (
                <li key={t} className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />{t}</li>
              ))}
            </ul>
          </div>
          <div className="reveal grid gap-3 sm:grid-cols-2">
            {([
              [Repeat, "Cover and swaps", "Rested, available stand-ins ranked for you. Swaps need a colleague’s yes and a lead’s approval."],
              [LineChart, "Fairness insights", "Load per person across shifts, nights, weekends and support duty."],
              [CalendarCheck2, "Calendar sync", "Published shifts appear in Google Calendar and Outlook."],
              [AskIcon, "Delta, the assistant", "Ask in plain words. It shows any change before making it."],
            ] as const).map(([Icon, t, d]) => (
              <div key={t} className="lit surface p-4">
                <Icon className="h-4 w-4 text-primary" />
                <p className="mt-3 text-[14px] font-semibold">{t}</p>
                <p className="mt-1 text-[13px] text-muted-foreground">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="plugins" className="mx-auto max-w-6xl px-5 py-20">
        <div className="reveal flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-xl">
            <p className="text-[13px] font-medium text-primary">Plugins</p>
            <h2 className="mt-2 text-[30px] font-semibold leading-tight tracking-[-0.025em]">Works with the tools you already run</h2>
          </div>
          <p className="max-w-sm text-[14px] text-muted-foreground">See what each plugin can read and where data goes before you install it. Remove it and its access ends.</p>
        </div>
        <div className="mt-8 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {CONNECTORS.map(c => <div key={c} className="surface flex h-14 items-center justify-center px-3 text-center text-[13px] font-medium text-muted-foreground">{c}</div>)}
        </div>
      </section>

      <section className="border-y bg-canvas">
        <div className="mx-auto grid max-w-6xl gap-6 px-5 py-12 sm:grid-cols-3">
          {([
            [ShieldCheck, "Kept apart", "Every query is limited to your organization, and fails if it isn’t."],
            [Lock, "Role-based access", "Admins, HR, team leads and employees each see what they should."],
            [Users, "Audit trail", "Rota edits, swaps, approvals and payroll runs are logged."],
          ] as const).map(([Icon, t, d]) => (
            <div key={t} className="flex gap-3"><Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><div><p className="text-[14px] font-semibold">{t}</p><p className="text-[13px] text-muted-foreground">{d}</p></div></div>
          ))}
        </div>
      </section>

      <section id="pricing" className="mx-auto max-w-6xl px-5 py-20">
        <div className="reveal text-center">
          <p className="text-[13px] font-medium text-primary">Pricing</p>
          <h2 className="mt-2 text-[30px] font-semibold tracking-[-0.025em]">Start free, grow when you need to</h2>
        </div>
        <div className="mt-10 grid gap-4 lg:grid-cols-3">
          {PLANS.map(p => (
            <div key={p.name} className={p.featured ? "surface-raised relative p-6 ring-1 ring-primary" : "lit surface p-6"}>
              <p className="text-[14px] font-semibold">{p.name}</p>
              <p className="mt-3 flex items-baseline gap-1.5"><span className="text-[32px] font-semibold tracking-[-0.03em]">{p.price}</span></p>
              <p className="text-[13px] text-muted-foreground">{p.note}</p>
              <ul className="mt-5 space-y-2 text-[13.5px]">{p.items.map(i => <li key={i} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />{i}</li>)}</ul>
              <Button asChild className="mt-6 w-full" variant={p.featured ? "default" : "outline"}><Link href={p.name === "Starter" ? "/signup" : "/contact"}>{p.name === "Starter" ? "Start free" : "Contact us"}</Link></Button>
            </div>
          ))}
        </div>
      </section>

      <section className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col items-center px-5 py-20 text-center">
          <h2 className="max-w-xl text-[30px] font-semibold leading-tight tracking-[-0.025em]">Publish your first fair rota this afternoon</h2>
          <p className="mt-3 text-[15px] text-muted-foreground">Add your team, define shifts, preview, publish.</p>
          <div className="mt-6 flex gap-2"><Button asChild size="lg"><Link href="/signup">Start free <ArrowRight /></Link></Button><Button asChild size="lg" variant="ghost"><Link href="/login">Sign in</Link></Button></div>
        </div>
      </section>
    </div>
  );
}
