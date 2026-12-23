import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page";

export const metadata: Metadata = { title: "Guide" };

type Guide = { id: string; title: string; who: string; steps: React.ReactNode[]; note?: string };
const To = ({ href, children }: { href: string; children: React.ReactNode }) => <Link href={href} className="font-medium text-foreground underline underline-offset-4">{children}</Link>;

const GUIDES: Guide[] = [
  {
    id: "rota", title: "Publish a rota", who: "Managers, HR and admins",
    steps: [
      <>Set up the team first. In <To href="/admin">Workforce setup</To>, add its people, its shifts and the days they can’t work.</>,
      <>Open <To href="/rota">Shift rota</To>, pick the team and the dates, and generate a rota. You see a preview before anything is saved.</>,
      <>Check it. Try another version if you don’t like the result, or save it as a draft and edit it.</>,
      <>Publish it. The people on it can see their shifts from then on.</>,
    ],
    note: "If someone can’t make it later, use Cover to ask who can take the shift, or let two people swap from Swap requests.",
  },
  {
    id: "time-off", title: "Take time off", who: "Everyone",
    steps: [
      <>Open <To href="/leave">Time off</To> to see what you have left and who else is away.</>,
      <>Ask for the dates. DeltaPro counts only the days you work, so weekends and holidays in your country aren’t used up.</>,
      <>Your manager or HR decides, and you’re told the answer.</>,
      <>If plans change, you can cancel a request that is waiting, or approved time off that hasn’t started.</>,
    ],
    note: "Leave types and yearly amounts come from the policies HR sets under Organization. A request can’t cross the end of a year, so send one for each year.",
  },
  {
    id: "payroll", title: "Run payroll", who: "HR and admins",
    steps: [
      <>In <To href="/payroll">Payroll</To>, give every employee a salary. Contractors aren’t in payroll. They send <To href="/invoices">invoices</To> instead.</>,
      <>Build a draft for the month. Each country and currency has its own run.</>,
      <>Go through what changed since last month, and any warnings. Correct salaries or attendance and rebuild the draft if you need to.</>,
      <>Finalize it. This publishes the payslips, and the figures are fixed from then on.</>,
      <>Send the money from your bank, then record the run as paid.</>,
    ],
    note: "DeltaPro doesn’t send money or file taxes. Check the tax and contribution figures with whoever is responsible for payroll in that country.",
  },
  {
    id: "assistant", title: "Connect an AI assistant", who: "Everyone, once an admin allows the app",
    steps: [
      <>In your assistant, add DeltaPro as a remote MCP server. The address is this site’s address followed by <code className="kbd">/api/mcp</code>.</>,
      <>The assistant sends you here to sign in and choose what it may see. If the app is new to your organization, ask an admin to allow it.</>,
      <>Ask it about your own shifts, time off, attendance or tasks.</>,
      <>When it prepares a change, such as a time off request, it gives you a link. Nothing happens until you open the link and confirm, within ten minutes.</>,
    ],
    note: "A connected assistant never gets pay, bank or tax details, documents or reviews. You can disconnect it at any time from Connected apps.",
  },
  {
    id: "plugin", title: "Install a plugin", who: "Admins",
    steps: [
      <>Open <To href="/integrations">Plugins</To> and choose the tool you use, such as Slack, Outlook or Jira.</>,
      <>Read what it can see and what it sends outside DeltaPro, then agree to it.</>,
      <>Connect your account with that service and choose which events it should act on.</>,
      <>Send a test, then check its recent deliveries to see that it works.</>,
    ],
    note: "If an update asks for more than you agreed to, the plugin stops until an admin has reviewed it.",
  },
];

export default function GuidePage() {
  return (
    <div className="space-y-5">
      <PageHeader title="Guide" description="How to do the things people ask about most." />
      <div className="grid items-start gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="On this page" className="lg:sticky lg:top-20">
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] lg:flex-col">{GUIDES.map(g => <li key={g.id}><a href={`#${g.id}`} className="block py-1 text-muted-foreground hover:text-foreground">{g.title}</a></li>)}</ul>
        </nav>
        <div className="max-w-2xl space-y-4">
          {GUIDES.map(g => (
            <section key={g.id} id={g.id} aria-labelledby={`${g.id}-title`} className="surface scroll-mt-20 p-5">
              <h2 id={`${g.id}-title`} className="section-title">{g.title}</h2>
              <p className="mt-0.5 text-[12.5px] text-muted-foreground">{g.who}</p>
              <ol className="mt-4 list-decimal space-y-2.5 pl-5 text-[13.5px] leading-relaxed marker:text-muted-foreground">{g.steps.map((s, i) => <li key={i} className="pl-1">{s}</li>)}</ol>
              {g.note && <p className="mt-4 border-t pt-3 text-[13px] leading-relaxed text-muted-foreground">{g.note}</p>}
            </section>
          ))}
          <p className="text-[13px] text-muted-foreground">Some of these need a paid plan. The page tells you when that is the case.</p>
        </div>
      </div>
    </div>
  );
}
