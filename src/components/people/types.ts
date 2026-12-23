export type WorkerType = "EMPLOYEE" | "CONTRACTOR" | "EOR";

/** Mirrors the items of GET /api/employees. */
export type Person = {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
  role: string;
  isActive: boolean;
  managerId: string | null;
  manager: { id: string; name: string | null; email: string } | null;
  country: string;
  timezone: string;
  workDays: number[];
  weeklyHours: number;
  profile: {
    employeeId: string; department: string | null; designation: string | null; phoneNumber: string | null; workerType: WorkerType;
    locationId: string | null; location: { id: string; name: string } | null; timezone: string | null; status: string;
  } | null;
  /** Only sent to the person, their manager and HR. */
  erasedAt?: string | null;
  dateOfJoining?: string | null;
  emergencyContact?: string | null;
};

/** Mirrors GET /api/employees/[id]. */
export type PersonDetail = Person & {
  subordinates: { id: string; name: string | null; email: string; image: string | null }[];
  can: { seePrivate: boolean; seePay: boolean };
};

/** Mirrors GET /api/employees/filters. A department of NO_DEPARTMENT stands for people without one. */
export type DirectoryFilters = { total: number; departments: string[]; countries: string[]; statuses: string[] };
export const NO_DEPARTMENT = "unset";

export type Location = { id: string; name: string; legalEntity: string | null; country: string; timezone: string; currency: string; workDays: number[] };

export const ROLES = [
  { value: "USER", label: "Employee" },
  { value: "DEV", label: "Engineer" },
  { value: "PM", label: "Team lead" },
  { value: "HR", label: "HR" },
  { value: "ADMIN", label: "Admin" },
];
export const roleLabel = (r: string) => ROLES.find(x => x.value === r)?.label ?? r;

export const WORKER_TYPES: { value: WorkerType; label: string; hint: string }[] = [
  { value: "EMPLOYEE", label: "Employee", hint: "Employed by your company." },
  { value: "CONTRACTOR", label: "Contractor", hint: "Works for themselves and sends you invoices." },
  { value: "EOR", label: "Employed by a partner", hint: "A partner company in their country employs them for you. DeltaPro only keeps the record; the partner handles their contract and payroll." },
];
export const workerLabel = (t?: WorkerType | null) => WORKER_TYPES.find(x => x.value === t)?.label ?? "Employee";

export const displayName = (p: { name: string | null; email: string }) => p.name || p.email;
export const statusOf = (p: Person) => (p.isActive ? p.profile?.status ?? "ACTIVE" : p.profile?.status === "TERMINATED" ? "TERMINATED" : "INACTIVE");
export const statusLabel = (s: string) => ({ ACTIVE: "Active", ON_LEAVE: "On leave", INACTIVE: "Inactive", TERMINATED: "Left" })[s] ?? s;
