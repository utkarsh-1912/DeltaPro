import type { EventType } from "../events";
import { getConnector } from "../registry";
import { EVENT_FIELDS, LIST_FIELDS, digestOf, parseManifest, type Permission, type PluginManifest } from "./manifest";

/**
 * The built-in plugins: one manifest per connector, saying what the connector really does. Change a
 * manifest together with its connector and raise the version. If it asks for more than before, every
 * organization using it stops until an admin agrees.
 */
type BuiltIn = Omit<PluginManifest, "schemaVersion" | "publisher" | "settings" | "events" | "actions" | "connector"> & {
    connector: string;
    /** Fields sent for an event. Defaults to nothing sent. */
    sends?: (event: EventType) => string[];
};

const LEAVE_MESSAGE = ["request.type", "request.typeName", "request.startDate", "request.endDate", "request.duration", "request.reason", "user.name", "user.email", "approver.name", "approver.email", "managers"];
const MESSAGE_FIELDS: Record<string, string[]> = {
    leave: LEAVE_MESSAGE,
    attendance: ["log.loginTime", "log.logoutTime", "log.isWfh", "log.location", "log.reason", "request.type", "request.date", "request.reason", "request.status", "user.name", "user.email", "approver.name", "approver.email", "managers"],
    rota: ["generation.startDate", "generation.endDate", "team.name", "assignments"],
    task: ["task.key", "task.title", "task.status", "task.priority", "task.projectName", "assignee.name", "assignee.email", "comment.body", "comment.author.name"],
    user: ["user.name", "user.email", "user.role"],
};
/** The lists an event really carries: a rota's assignments, and who can decide a request. */
const listsOf = (event: EventType) => LIST_FIELDS.filter(f => (f === "assignments" ? event.startsWith("rota.") : event.startsWith("leave.") || event === "attendance.regularization_requested"));
const known = (event: EventType, fields: string[]) => fields.filter(f => EVENT_FIELDS[event]?.includes(f) || listsOf(event).includes(f));
const messages = (event: EventType) => known(event, MESSAGE_FIELDS[event.split(".")[0]] ?? []);
const everything = (event: EventType) => [...(EVENT_FIELDS[event] ?? []), ...listsOf(event)];
const calendar = (event: EventType) => event.startsWith("leave.")
    ? ["request.type", "request.startDate", "request.endDate", "request.isHalfDay", "request.reason", "user.name", "user.email"]
    : ["generation.startDate", "generation.endDate", "team.name", "assignments"];

const reads = (what: string): { permission: Permission; reason: string }[] => [
    { permission: "leave:read", reason: `To ${what} when time off is requested, decided or cancelled.` },
    { permission: "attendance:read", reason: `To ${what} about clock-ins and attendance corrections.` },
    { permission: "rotas:read", reason: `To ${what} when a rota is published or changes.` },
    { permission: "tasks:read", reason: `To ${what} when tasks change or get comments.` },
    { permission: "people:read", reason: `To ${what} when people join, change or leave.` },
];

const BUILT_IN: BuiltIn[] = [
    {
        id: "slack", version: "1.0.0", name: "Slack", category: "Messaging", connector: "slack",
        summary: "Channel posts, direct messages, and approvals with one click.",
        description: "Posts the events you choose to a channel and messages the people involved. Approvers can answer time off and attendance requests from the message. DeltaPro checks that the person who clicked is allowed to decide.",
        permissions: [...reads("send a message"), { permission: "leave:decide", reason: "To carry out Approve and Reject when an approver clicks them in Slack." }, { permission: "attendance:write", reason: "To carry out decisions on attendance corrections made in Slack." }],
        hosts: ["slack.com", "hooks.slack.com"], sends: messages,
        dataSent: ["The message text for each event you choose: names, dates, the reason someone gave, shift times, task titles and comments.", "Work emails, to find the right person in Slack.", "Coming in: who clicked a button, and which one."],
    },
    {
        id: "teams", version: "1.0.0", name: "Microsoft Teams", category: "Messaging", connector: "teams",
        summary: "Cards in a Teams channel for the events you choose.",
        description: "Posts a card to one channel through a Teams workflow. Everyone in the channel can read it. Cards link back to DeltaPro. Decisions are made there, not in Teams.",
        permissions: reads("post a card"), hosts: [], hostNote: "The workflow address you paste, run by Microsoft Power Automate.", sends: messages,
        dataSent: ["The card for each event you choose: names, dates, the reason someone gave, shift times, task titles and comments."],
    },
    {
        id: "email", version: "1.0.0", name: "Email", category: "Messaging", connector: "email",
        summary: "Emails to approvers, requesters and assignees from your own address.",
        description: "Sends emails through your Resend or SendGrid account. Password resets and invitations for your organization also use it while it is on. When it is off, those come from DeltaPro's own address.",
        permissions: reads("send an email"), hosts: ["api.resend.com", "api.sendgrid.com"], sends: messages,
        dataSent: ["The email for each event you choose, with the recipient's address, to the email service you pick.", "Password reset and invitation emails, including their links."],
    },
    {
        id: "google-calendar", version: "1.0.0", name: "Google Calendar", category: "Calendar", connector: "google_calendar",
        summary: "Approved time off and published shifts in a shared calendar.",
        description: "Adds an all-day entry for approved time off and a timed entry for each published shift, and removes them when they are cancelled. It doesn't read your calendar.",
        permissions: [{ permission: "leave:read", reason: "To add approved time off and remove cancelled time off." }, { permission: "rotas:read", reason: "To add published shifts." }],
        hosts: ["www.googleapis.com", "oauth2.googleapis.com", "accounts.google.com"], sends: calendar,
        dataSent: ["Names, the kind of leave, its dates and the reason given. Anyone who can see the calendar can read them.", "Names, shift names and shift times.", "Work emails, only if you choose to invite people."],
    },
    {
        id: "outlook", version: "1.0.0", name: "Outlook", category: "Calendar", connector: "outlook",
        summary: "Approved time off and published shifts in a Microsoft 365 calendar.",
        description: "Adds approved time off as out of office and a timed entry for each published shift, and removes them when they are cancelled. It doesn't read your calendar, although Microsoft's permission for it covers reading too.",
        permissions: [{ permission: "leave:read", reason: "To add approved time off and remove cancelled time off." }, { permission: "rotas:read", reason: "To add published shifts." }],
        hosts: ["graph.microsoft.com", "login.microsoftonline.com"], sends: calendar,
        dataSent: ["Names, the kind of leave, its dates and the reason given. Anyone who can see the calendar can read them.", "Names, shift names and shift times.", "Work emails, only if you choose to invite people."],
    },
    {
        id: "zoho-people", version: "1.0.0", name: "Zoho People", category: "People and HR", connector: "zoho_people",
        summary: "People come in from Zoho. Approved leave goes back.",
        description: "Reads employees from Zoho People on a schedule: new people get accounts, changed details are updated and people who left are deactivated. Sends approved leave for the leave types you map, and finished attendance sessions if you turn that on.",
        permissions: [{ permission: "people:write", reason: "To add, update and deactivate people from Zoho." }, { permission: "leave:read", reason: "To send approved and cancelled leave." }, { permission: "attendance:read", reason: "To send finished sessions, if you turn that on." }],
        hosts: ["zoho.com", "zoho.in", "zoho.eu", "zoho.com.au", "zoho.jp", "zohocloud.ca", "zoho.sa"].flatMap(d => [`people.${d}`, `accounts.${d}`]),
        sends: e => e.startsWith("leave.") ? ["request.id", "request.type", "request.startDate", "request.endDate", "request.isHalfDay", "request.reason", "user.email"] : ["log.loginTime", "log.logoutTime", "user.email"],
        dataSent: ["Work email, leave type, dates and reason for approved leave.", "Work email with clock-in and clock-out times, if you turn that on.", "Coming in: names, work emails, employee numbers, departments, job titles, phone numbers and managers."],
    },
    {
        id: "hr-systems", version: "1.0.0", name: "Other HR systems", category: "People and HR", connector: "hris_webhook",
        summary: "Joiners, changes and leavers from any HR system that can send a webhook.",
        description: "Your HR system, or a tool between the two, posts people to an address in DeltaPro and signs each call with a shared secret. You can also have approved leave and attendance sent back to an address you choose.",
        permissions: [{ permission: "people:write", reason: "To add, update and deactivate people your HR system sends." }, { permission: "leave:read", reason: "To send approved and cancelled leave back." }, { permission: "attendance:read", reason: "To send attendance back, if you choose those events." }],
        hosts: [], hostNote: "The address you enter for your HR system, if you want data sent back.", sends: everything,
        dataSent: ["The full record of each event you choose, only if you enter an address.", "Coming in: names, work emails, employee numbers, departments, job titles, phone numbers and managers."],
    },
    {
        id: "bamboohr", version: "1.0.0", name: "BambooHR", category: "People and HR", connector: "bamboohr",
        summary: "New hires and changed details from your BambooHR directory.",
        description: "Reads the employee directory on a schedule. New people get accounts, and names, departments, job titles and phone numbers stay up to date. Nothing is sent to BambooHR. Its directory leaves out people who left, so deactivate them here.",
        permissions: [{ permission: "people:write", reason: "To add and update people from the BambooHR directory." }], hosts: ["api.bamboohr.com"],
        dataSent: ["Nothing about your people is sent.", "Coming in: names, work emails, employee ids, departments, job titles and phone numbers."],
    },
    {
        id: "jira", version: "1.0.0", name: "Jira", category: "Work tracking", connector: "jira",
        summary: "Tasks as Jira issues, with status kept in step both ways.",
        description: "Creates a Jira issue for each task in the projects you map, and sends later changes to the title, status and comments. If you add the webhook in Jira, status changes there move the task here. Other changes made in Jira don't come back.",
        permissions: [{ permission: "tasks:read", reason: "To create and update the matching issues." }, { permission: "tasks:write", reason: "To move a task when its Jira issue moves." }],
        hosts: [], hostNote: "Your own Jira site, from the address you enter.",
        sends: e => known(e, ["task.id", "task.key", "task.title", "task.description", "task.status", "task.projectKey", "comment.body", "comment.author.name"]),
        dataSent: ["Task key, title, description, status and comments with the name of who wrote them.", "Coming in: status changes of linked issues."],
    },
    {
        id: "github", version: "1.0.0", name: "GitHub", category: "Work tracking", connector: "github",
        summary: "Tasks move when a pull request that mentions them opens or merges.",
        description: "GitHub calls DeltaPro when a pull request changes. If its title, branch or text has a task key, the task moves and gets a comment with the link. DeltaPro never calls GitHub and can't see your code.",
        permissions: [{ permission: "tasks:write", reason: "To move tasks and add a comment with the pull request's link." }], hosts: [],
        dataSent: ["Nothing is sent to GitHub.", "Coming in: the title, branch name, text and link of pull requests. Only the number and link are kept."],
    },
    {
        id: "devices", version: "1.0.0", name: "Attendance devices", category: "Attendance devices", connector: "device",
        summary: "Clock-ins from badge readers and other terminals.",
        description: "A terminal, or the software that runs it, posts punches to an address in DeltaPro with a token you set. Fingerprints and face data are not accepted or stored. Only who, when and in or out.",
        permissions: [{ permission: "attendance:write", reason: "To record the clock-ins and clock-outs your devices send." }], hosts: [],
        dataSent: ["Nothing is sent to the device.", "Coming in: work email or employee number, time, direction and device id."],
    },
    {
        id: "scim", version: "1.0.0", name: "SCIM provisioning", category: "Sign-in and accounts", connector: "scim",
        summary: "Accounts created and closed by Okta, Entra ID or another identity provider.",
        description: "Your identity provider creates, updates and deactivates DeltaPro accounts using the SCIM 2.0 standard and a token you set. Deactivating keeps attendance and leave history.",
        permissions: [{ permission: "people:write", reason: "To create, update and deactivate the accounts your identity provider manages." }, { permission: "people:read", reason: "Your identity provider looks people up to match accounts." }], hosts: [],
        dataSent: ["When your identity provider asks: names, work emails, employee numbers, departments, job titles, phone numbers and whether each account is active."],
    },
    {
        id: "webhooks", version: "1.0.0", name: "Webhooks", category: "Build your own", connector: "webhook",
        summary: "Signed JSON to your own address for any event.",
        description: "Sends every event you choose to an https address of yours, as it is recorded in DeltaPro. Add a signing secret so your side can check where it came from. Use it with your own services or an automation tool.",
        permissions: reads("send the event"), hosts: [], hostNote: "The address you enter.", sends: everything,
        dataSent: ["The full record of each event you choose, including names, work emails, reasons and comments."],
    },
];

export const CATALOGUE: PluginManifest[] = BUILT_IN.map(({ sends, connector, ...m }) => {
    const c = getConnector(connector);
    if (!c) throw new Error(`Plugin ${m.id} names an unknown connector.`);
    const events = !c.handle || !sends ? [] : c.supportedEvents === "*" ? Object.keys(EVENT_FIELDS) as EventType[] : c.supportedEvents;
    return parseManifest({
        ...m, schemaVersion: 1, publisher: "DeltaPro", connector, settings: c.fields,
        events: events.map(type => ({ type, fields: sends!(type) })),
    }, "built-in");
});

const byId = new Map(CATALOGUE.map(m => [m.id, m]));
const byConnector = new Map(CATALOGUE.map(m => [m.connector!, m]));
export const builtIn = (id: string) => byId.get(id);
export const builtInFor = (provider: string) => byConnector.get(provider);
export const DIGESTS = new Map(CATALOGUE.map(m => [m.id, digestOf(m)]));
