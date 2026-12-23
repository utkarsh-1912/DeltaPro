import type { Metadata } from "next";
import Link from "next/link";
import { Fact, LegalPage, OPERATOR, Operator } from "@/components/work/legal";

export const metadata: Metadata = { title: "Terms", description: "The terms for using DeltaPro." };

const SECTIONS = [
  { title: "Who these terms are with", body: <><p>These terms are between the organization that uses DeltaPro and the operator of this site. If you use DeltaPro because of your job, your organization’s own rules apply to you too.</p><Operator /></> },
  { title: "What DeltaPro does", body: <p>DeltaPro helps organizations plan shifts and keep records of attendance, time off, payroll, expenses, equipment, documents, tasks and performance. Which parts you can use depends on your plan and your role.</p> },
  { title: "Accounts", body: <ul>
    <li>Give accurate details and keep your password to yourself. Don’t share an account.</li>
    <li>Admins decide who has an account and what role they have. They can deactivate accounts.</li>
    <li>Tell your admin quickly if you think someone else has used your account.</li>
  </ul> },
  { title: "Your organization’s responsibilities", body: <ul>
    <li>Having the right to record the personal data it enters, and telling its people about it. The <Link href="/privacy" className="text-foreground underline underline-offset-4">privacy page</Link> says what is stored.</li>
    <li>Checking that rotas, leave policies and working hours follow the employment law and contracts that apply to it.</li>
    <li>Checking every payroll run before it is finalized or paid.</li>
    <li>Deciding which plugins and assistants to allow, and what they may see.</li>
  </ul> },
  { title: "Payroll, tax and working time", body: <p>DeltaPro calculates from the rules and figures it has been given. Those can be incomplete or out of date for your country or your case. It doesn’t send money, file taxes or give legal, tax or financial advice. Marking a run or an invoice as paid only records it.</p> },
  { title: "Automatic suggestions", body: <p>Generated rotas, explanations and assistant answers can be wrong. A person should check them before relying on them, especially when they affect someone’s work or pay.</p> },
  { title: "Fair use", body: <><p>Don’t:</p><ul>
    <li>try to reach data that isn’t yours, or get around permissions or plan limits;</li>
    <li>upload malware, or anything you have no right to share;</li>
    <li>overload the service or interfere with other people’s use of it;</li>
    <li>use it to harass anyone or to treat people unlawfully.</li>
  </ul></> },
  { title: "Your content", body: <p>What your organization enters stays its own. The operator may store and process it to run the service, and may send it to the services your organization connects.</p> },
  { title: "Other services", body: <p>Plugins connect DeltaPro to services run by others. Those services have their own terms, and may change or stop working.</p> },
  { title: "Plans and seats", body: <p>Plans limit how many people an organization can have and which features it can use. If the operator sells plans online, Paddle is the seller, takes the payment and sends the invoice under its own terms, which you see at checkout. A subscription renews every month until an admin cancels it. Otherwise, price and payment are agreed with the operator directly.</p> },
  { title: "Availability", body: <p>These terms don’t promise a level of uptime or support. Keep your own copy of records you must be able to produce, such as payslips and payroll registers.</p> },
  { title: "Ending use", body: <p>You can stop using DeltaPro at any time. Export what you need first. Ask the operator to close an organization or delete its data, because there is no button for that in the app.</p> },
  { title: "Law", body: <p>Governing law: <Fact value={OPERATOR.law} missing="not stated. The operator of this site has not said which law applies." /> Nothing here takes away rights that the law says you can’t give up.</p> },
  { title: "Changes to these terms", body: <p>The date at the top changes when these terms do.</p> },
];

export default function TermsPage() {
  return <LegalPage title="Terms" intro="The terms for using this software, in plain language." sections={SECTIONS} />;
}
