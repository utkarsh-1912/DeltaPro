import type { z } from "zod";

export type PayLine = { code: string; label: string; amount: number };

/** One setting on a person's salary. The salary form is drawn from these. */
export type PackField = {
    key: string;
    label: string;
    /** "lines" is a list of { label, kind: "fixed" | "percent", value } entered by the admin. */
    type: "percent" | "boolean" | "select" | "lines";
    default: unknown;
    options?: { value: string; label: string }[];
    help?: string;
};

/** Encrypted one by one and only ever shown masked. Bank details are deleted when a person's data is erased. */
export type IdentifierField = {
    key: string;
    label: string;
    kind: "tax" | "bank";
    pattern: string;
    /** Finishes "<label> ", for example "looks like ABCDE1234F". */
    rule: string;
    uppercase?: boolean;
};

export type Coverage = { calculates: string; leavesOut: string; taxYear: string; reviewed: string };

export type PayInput<S> = {
    currency: string;
    annualAmount: number;
    settings: S;
    month: string; // yyyy-MM
    daysInMonth: number;
    unpaidDays: number;
};

export type PayResult = {
    monthlyGross: number; // a full month, before unpaid days
    earnings: PayLine[];
    deductions: PayLine[];
    employerContributions: PayLine[];
    gross: number;
    totalDeductions: number;
    totalEmployer: number;
    /** Things the person running payroll should look at. */
    warnings: string[];
};

export type RegisterRow = {
    employeeId: string | null; name: string | null; email: string | null; department: string | null;
    paidDays: number; unpaidDays: number; earnings: PayLine[]; deductions: PayLine[]; employerContributions: PayLine[];
    gross: number; reimbursements: number; net: number;
};

/** Everything country-specific about payroll. To add a country, write one file and list it in index.ts. */
export type PayrollPack<S = any> = {
    id: string;
    country: string | null; // null: used for every country without its own pack
    currency: string | null; // the only currency its rules work in, or null for any
    name: string;
    coverage: Coverage;
    amount: { label: string; help: string };
    settings: PackField[];
    schema: z.ZodType<S, z.ZodTypeDef, unknown>;
    identifiers: IdentifierField[];
    calculate: (input: PayInput<S>) => PayResult;
    exports?: { id: string; label: string; rows: (slips: RegisterRow[]) => unknown[][] }[];
};

export const sumLines = (lines: PayLine[]) => lines.reduce((n, l) => n + l.amount, 0);
