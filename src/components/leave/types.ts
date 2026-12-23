export type LeaveStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
export type Balance = { id: string; type: string; name: string; total: number; used: number; available: number; pending: number };
export type LeaveType = { code: string; name: string; paid: boolean };
export type LeaveRequest = { id: string; type: string; typeName: string; startDate: string; endDate: string; status: LeaveStatus; reason: string | null; isHalfDay: boolean; duration: number; approver: { name: string | null } | null };
export type Absence = { id: string; startDate: string; endDate: string; status: "PENDING" | "APPROVED" };
export type Approval = Absence & { typeName: string; reason: string | null; isHalfDay: boolean; duration: number; user: { id: string; name: string | null; image: string | null }; available: number | null; alsoAway: (Absence & { name: string | null })[] };
export type TeamMonth = {
  month: string; notShown: number;
  people: { id: string; name: string; image: string | null; country: string; off: string[]; holidays: { date: string; name: string }[]; absences: (Absence & { isHalfDay: boolean })[] }[];
};

export const daysText = (n: number, number: (n: number) => string) => `${number(n)} ${n === 1 ? "day" : "days"}`;
/** Dates arrive as calendar days, sometimes with a midnight time attached. */
export const dayOf = (value: string) => value.slice(0, 10);
