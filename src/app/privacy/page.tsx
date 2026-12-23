import type { Metadata } from "next";
import { LegalPage, Operator } from "@/components/work/legal";

export const metadata: Metadata = { title: "Privacy", description: "What DeltaPro stores about people, who can see it and where it can go." };

const SECTIONS = [
  { title: "Who is responsible", body: <>
    <p>DeltaPro is used by organizations to manage their own people. Your organization decides what to record about you and which features to use. The operator of this site runs the software for it.</p>
    <Operator />
    <p>If your question is about your own record, ask your HR team or an admin in your organization first.</p>
  </> },
  { title: "What is stored", body: <>
    <p>Depending on what your organization uses, DeltaPro can hold:</p>
    <ul>
      <li>Your account: name, email address, picture link, role, and a one-way hash of your password. If you sign in with Google or Microsoft, the link to that account and the sign-in tokens it returns.</li>
      <li>Your work record: employee number, department, job title, manager, phone number, emergency contact, start date, location, time zone and the way you are employed.</li>
      <li>Working time: rotas, swaps, cover requests and any reason given, clock-in and clock-out times, corrections, and whether you worked from home.</li>
      <li>Your position when you clock in or out, if your organization limits this to a place of work. It is the coordinates, their accuracy and the distance from that place.</li>
      <li>Time off: dates, type, balances and any reason you write. A reason or a sick leave request can say something about your health.</li>
      <li>Pay: salary, payslips, expense claims and receipts, contractor invoices, and the tax and bank numbers payroll needs in your country.</li>
      <li>Performance: goals, reviews, ratings and feedback.</li>
      <li>Work content: tasks, comments, knowledge pages, documents, checklists and equipment you have been given.</li>
      <li>Records of use: notifications, devices you turned them on for, apps you connected, and a log of important changes with who made them.</li>
    </ul>
  </> },
  { title: "What it is used for", body: <p>The software uses this information to do the jobs your organization set it up for: planning shifts, recording time, deciding requests, calculating pay, running reviews, sending notifications and showing who changed what. It has no advertising and no analytics or tracking scripts.</p> },
  { title: "Who can see it", body: <>
    <p>Each organization’s data is kept separate from every other’s. Inside your organization:</p>
    <ul>
      <li>Colleagues can see your name, email, phone number, job title and team, and rotas and time off dates that affect them.</li>
      <li>Your manager can also see and decide your time off, attendance corrections and claims, and read your personal documents and submitted reviews.</li>
      <li>HR and admins can see your full record, including pay.</li>
      <li>Peer reviews about you go to your manager and HR. You are not shown them.</li>
      <li>Private feedback is visible to the sender, the person it is for, that person’s manager and HR.</li>
    </ul>
    <p>The people who run the servers and database for the operator may have technical access to what is stored there.</p>
  </> },
  { title: "Where it can go", body: <>
    <p>Data stays in DeltaPro’s database unless one of these is switched on. Each service then handles what it receives under its own terms, and may be in another country.</p>
    <ul>
      <li>Sign-in with Google or Microsoft.</li>
      <li>Email, sent through Resend or SendGrid.</li>
      <li>A file storage service, if the operator uses one for uploaded documents and receipts. The files are private there, and a link to open one works for a minute.</li>
      <li>Notifications you turn on for a device. They pass through your browser maker’s push service, encrypted so it can’t read them.</li>
      <li>Plugins an admin connects. These include Slack, Microsoft Teams, Google Calendar, Outlook, Jira, GitHub, Zoho People, other HR systems, attendance devices and webhooks. The plugin’s page lists what it sends. This can include names, work emails, dates, shifts, tasks and the reason given for time off.</li>
      <li>Paddle, if an admin buys a plan online. It gets what the buyer enters at checkout, the plan, the number of seats and an internal id for the organization. DeltaPro never sees card numbers.</li>
      <li>Google Gemini, if the operator turns on AI features. An explanation of a rota sends the team name, dates, names, shifts and who was on leave. The built-in assistant may send the sentence you typed.</li>
      <li>An outside AI assistant that you connect yourself. It can read only what you allow, and never pay, bank or tax details, documents or reviews.</li>
      <li>A message service that alerts the operator when a background job fails.</li>
    </ul>
  </> },
  { title: "How it is protected", body: <p>Passwords are stored only as hashes. Tax and bank numbers, and the credentials of connected services, are encrypted before they are saved, and the numbers are shown shortened on screen. Access is checked on the server for each request. No system is free of risk, and these measures don’t remove it.</p> },
  { title: "How long it is kept", body: <>
    <p>This is how the software behaves by default. It isn’t a promise about how long your organization or the operator keeps copies elsewhere, such as backups and exports.</p>
    <ul>
      <li>Finished deliveries to connected services are cleared after about 30 days, and notifications after about 180 days.</li>
      <li>Expired password reset links are cleared daily.</li>
      <li>Everything else stays until someone deletes it, or an admin erases your data after you leave.</li>
    </ul>
    <p>Erasing replaces your name and email, and removes your picture, password, phone number, emergency contact, bank details, recorded positions, reasons for time off, notifications, connected apps and personal documents. Payslips, submitted invoices, tax numbers, attendance hours, expense receipts and the change log are kept. Text that others wrote, such as comments and reviews, isn’t searched for your name.</p>
  </> },
  { title: "Your choices", body: <>
    <ul>
      <li>Download a copy of the data held about you from Settings. Peer reviews and the full tax and bank numbers are left out of the file.</li>
      <li>Ask HR to correct anything that is wrong.</li>
      <li>Disconnect an outside assistant at any time.</li>
      <li>Ask your organization to erase your data after you leave.</li>
    </ul>
    <p>The law where you live may give you more rights than these, and the right to complain to a data protection authority.</p>
  </> },
  { title: "Cookies and browser storage", body: <p>DeltaPro sets cookies that keep you signed in and protect sign-in forms. Your browser also remembers display choices, such as the theme, the menu layout and the last team you opened. If you turn on notifications for a device, it also keeps the small script that shows them. None of these are used to follow you on other sites.</p> },
  { title: "Changes to this page", body: <p>The date at the top changes when this page does.</p> },
];

export default function PrivacyPage() {
  return <LegalPage title="Privacy" intro="What this software stores about people, who can see it, where it can be sent and what you can do about it." sections={SECTIONS} />;
}
