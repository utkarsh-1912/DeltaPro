import { Role } from "@prisma/client";

type Scope = {
    /** Shown on the consent page and in Connected apps. */
    label: string;
    detail: string;
    /** Asks for a change. Every change still waits for the person to confirm it. */
    writes: boolean;
    roles: Role[];
};

const EVERYONE: Role[] = Object.values(Role);

/** What an outside assistant can ask for. There is no scope for pay, bank or tax details, documents, reviews or administration. */
export const SCOPES = {
    "profile:read": { label: "See who you are", detail: "Your name, job title, organization and time zone.", writes: false, roles: EVERYONE },
    "schedule:read": { label: "See your shifts", detail: "Your own upcoming shifts and weekend duties.", writes: false, roles: EVERYONE },
    "leave:read": { label: "See your time off", detail: "Your balances and your own requests. Reasons are not shared.", writes: false, roles: EVERYONE },
    "leave:request": { label: "Prepare time off requests for you", detail: "Nothing is sent until you confirm it in DeltaPro.", writes: true, roles: EVERYONE },
    "directory:read": { label: "Look up colleagues", detail: "Name, job title, department and work email of active people.", writes: false, roles: EVERYONE },
    "attendance:read": { label: "See your attendance", detail: "Your own clock-in and clock-out times. Locations are not shared.", writes: false, roles: EVERYONE },
    "tasks:read": { label: "See your tasks", detail: "Tasks assigned to you, and the names of projects.", writes: false, roles: EVERYONE },
    "tasks:write": { label: "Prepare task changes for you", detail: "New tasks, status changes and comments. Nothing changes until you confirm it in DeltaPro.", writes: true, roles: EVERYONE },
    "leave:approve": {
        label: "Prepare time off decisions for you",
        detail: "See requests waiting for you: the person's name, dates and days. Nothing is decided until you confirm it in DeltaPro.",
        writes: true,
        roles: [Role.ADMIN, Role.HR, Role.PM],
    },
} satisfies Record<string, Scope>;

export type ScopeName = keyof typeof SCOPES;
export const SCOPE_NAMES = Object.keys(SCOPES) as ScopeName[];
/** Enough to be useful. Anything more is asked for when it is needed. */
export const BASIC_SCOPES: ScopeName[] = ["profile:read"];

export const isScope = (s: string): s is ScopeName => Object.hasOwn(SCOPES, s);
export const parseScopes = (value: string) => [...new Set(value.split(" ").filter(isScope))];

/** What this person's role and the organization's rule leave of the scopes. */
export const permittedScopes = (role: Role, maxScopes: string[]) => SCOPE_NAMES.filter(s => (SCOPES[s].roles as Role[]).includes(role) && maxScopes.includes(s));

export const describeScopes = (scopes: string[]) => scopes.filter(isScope).map(s => ({ scope: s, label: SCOPES[s].label, detail: SCOPES[s].detail, writes: SCOPES[s].writes }));
