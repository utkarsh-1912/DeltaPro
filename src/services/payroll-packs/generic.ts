import { z } from "zod";
import { roundMoney } from "./money";
import { sumLines, type PayLine, type PayrollPack } from "./types";

const line = z.object({
    label: z.string().trim().min(1, "Give every line a name").max(60),
    kind: z.enum(["fixed", "percent"]),
    value: z.number().min(0).max(1_000_000_000),
}).refine(l => l.kind === "fixed" || l.value <= 100, "A percentage can't be more than 100");
const lines = z.array(line).max(20).default([]);
const schema = z.object({ deductions: lines, employerContributions: lines });
type Settings = z.infer<typeof schema>;

/** Every country without its own pack. It knows no tax rules and says so. */
export const genericPack: PayrollPack<Settings> = {
    id: "GENERIC",
    country: null,
    currency: null,
    name: "Other countries",
    coverage: {
        calculates: "One twelfth of the yearly amount, less unpaid days, and the deductions and employer contributions you enter yourself.",
        leavesOut: "Every country’s tax and social security rules. No tax is worked out here. Check the figures with a local payroll provider before you pay.",
        taxYear: "None",
        reviewed: "2026-12-23",
    },
    amount: { label: "Yearly gross pay", help: "Before the deductions below. Employer contributions are added on top." },
    settings: [
        { key: "deductions", label: "Deductions from pay", type: "lines", default: [], help: "Each month: a fixed amount, or a percentage of that month’s gross pay." },
        { key: "employerContributions", label: "Employer contributions", type: "lines", default: [], help: "Paid by the company on top of gross pay." },
    ],
    schema,
    identifiers: [
        { key: "taxId", label: "Tax number", kind: "tax", pattern: "^[A-Z0-9 ./-]{4,30}$", rule: "has 4 to 30 letters and digits", uppercase: true },
        { key: "socialId", label: "Social security number", kind: "tax", pattern: "^[A-Z0-9 ./-]{4,30}$", rule: "has 4 to 30 letters and digits", uppercase: true },
        { key: "bankAccount", label: "Bank account or IBAN", kind: "bank", pattern: "^[A-Z0-9 -]{4,42}$", rule: "has 4 to 42 letters and digits", uppercase: true },
        { key: "bankCode", label: "Bank code", kind: "bank", pattern: "^[A-Z0-9 -]{3,20}$", rule: "is a SWIFT, sort or routing code of 3 to 20 characters", uppercase: true },
    ],
    calculate({ annualAmount, currency, settings, daysInMonth, unpaidDays }) {
        const monthlyGross = annualAmount / 12;
        const gross = roundMoney(monthlyGross * (Math.max(0, daysInMonth - unpaidDays) / daysInMonth), currency);
        const build = (prefix: string, entries: Settings["deductions"]): PayLine[] => gross === 0 ? [] : entries
            .map((e, i) => ({ code: `${prefix}${i + 1}`, label: e.label, amount: roundMoney(e.kind === "fixed" ? e.value : gross * (e.value / 100), currency) }))
            .filter(l => l.amount > 0);
        const deductions = build("D", settings.deductions);
        const employerContributions = build("E", settings.employerContributions);
        return {
            monthlyGross,
            earnings: [{ code: "SALARY", label: "Salary", amount: gross }],
            deductions,
            employerContributions,
            gross,
            totalDeductions: roundMoney(sumLines(deductions), currency),
            totalEmployer: roundMoney(sumLines(employerContributions), currency),
            warnings: deductions.length ? [] : ["No deductions are set, so gross pay goes out in full. Check whether tax must be withheld."],
        };
    },
};
