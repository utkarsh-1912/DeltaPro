import { z } from "zod";
import { sumLines, type PayLine, type PayrollPack } from "./types";

/*
 * Rates, reviewed 23 December 2026:
 * - Income tax, tax year 2026-27: same slabs, rebate and cess as 2025-26.
 *   https://www.incometax.gov.in/iec/foportal/help/individual/return-applicable-1
 *   https://taxguru.in/income-tax/income-tax-rates-ay-2026-27-ay-2027-28.html
 * - Provident fund wage ceiling: 15,000 until 16 September 2026, then 25,000. September is split by days.
 *   https://kpmg.com/xx/en/our-insights/gms-flash-alert/2026/flash-alert-2026-253.html
 * - ESI limit 21,000, 0.75% and 3.25%. https://www.sgcms.com/regulatory-updates/esic-wage-ceiling-and-exempted-employee-re-notified-under-the-social-security-code/
 * - Professional tax: Karnataka Act 33 of 2025 and the Maharashtra GST department's schedule.
 */
const PF_RATE = 0.12;
const EPS_RATE = 0.0833;
const ESI_GROSS_LIMIT = 21000;
const ESI_EMPLOYEE_RATE = 0.0075;
const ESI_EMPLOYER_RATE = 0.0325;
const RATES_FROM = "2025-04", RATES_TO = "2027-03";

const STATES = [
    { value: "NONE", label: "None" },
    { value: "AP", label: "Andhra Pradesh" }, { value: "GJ", label: "Gujarat" }, { value: "KA", label: "Karnataka" },
    { value: "MH", label: "Maharashtra" }, { value: "MH_W", label: "Maharashtra, women’s rate" },
    { value: "TG", label: "Telangana" }, { value: "WB", label: "West Bengal" },
] as const;

const schema = z.object({
    basicPercent: z.number().min(10).max(100).default(50),
    hraPercent: z.number().min(0).max(100).default(40),
    pfEnabled: z.boolean().default(true),
    pfCapped: z.boolean().default(true),
    epsMember: z.boolean().default(true),
    esiEnabled: z.boolean().default(true),
    ptState: z.enum(STATES.map((s): string => s.value) as [string, ...string[]]).default("NONE"),
    taxRegime: z.enum(["NEW", "OLD"]).default("NEW"),
});
type Settings = z.infer<typeof schema>;

/** Professional tax for a month, on a full month's gross. `month` is 1 to 12. */
export function professionalTax(state: string, monthlyGross: number, month: number): number {
    switch (state) {
        case "MH":
            if (monthlyGross <= 7500) return 0;
            if (monthlyGross <= 10000) return 175;
            return month === 2 ? 300 : 200;
        case "MH_W":
            return monthlyGross <= 25000 ? 0 : month === 2 ? 300 : 200;
        case "KA":
            return monthlyGross < 25000 ? 0 : month === 2 ? 300 : 200;
        case "TG":
        case "AP":
            return monthlyGross > 20000 ? 200 : monthlyGross > 15000 ? 150 : 0;
        case "GJ":
            return monthlyGross >= 12000 ? 200 : 0;
        case "WB":
            if (monthlyGross > 40000) return 200;
            if (monthlyGross > 25000) return 150;
            if (monthlyGross > 15000) return 130;
            return monthlyGross > 10000 ? 110 : 0;
        default:
            return 0;
    }
}

function slabTax(income: number, slabs: [number, number][]): number {
    let tax = 0, lower = 0;
    for (const [upper, rate] of slabs) {
        if (income <= lower) break;
        tax += (Math.min(income, upper) - lower) * rate;
        lower = upper;
    }
    return tax;
}

/** Yearly income tax on salary with 4% cess, after the standard deduction and rebate. */
export function annualIncomeTax(annualGross: number, regime: string): number {
    if (regime === "OLD") {
        const taxable = Math.max(0, annualGross - 50000);
        if (taxable <= 500000) return 0;
        return Math.round(slabTax(taxable, [[250000, 0], [500000, 0.05], [1000000, 0.2], [Infinity, 0.3]]) * 1.04);
    }
    const taxable = Math.max(0, annualGross - 75000);
    if (taxable <= 1200000) return 0;
    const tax = slabTax(taxable, [[400000, 0], [800000, 0.05], [1200000, 0.1], [1600000, 0.15], [2000000, 0.2], [2400000, 0.25], [Infinity, 0.3]]);
    // Marginal relief: just above the rebate limit, tax can't be more than the income above it.
    return Math.round(Math.min(tax, taxable - 1200000) * 1.04);
}

/** The part of basic pay that provident fund is charged on. */
export function pfWage(basic: number, capped: boolean, month: string): number {
    if (!capped) return basic;
    const before = Math.min(basic, 15000), after = Math.min(basic, 25000);
    if (month < "2026-09") return before;
    return month === "2026-09" ? (before * 16 + after * 14) / 30 : after;
}

/** The yearly amount is cost to company, so employer PF and ESI come out of it before gross pay. */
function monthlyGrossOf(annual: number, s: Settings, month: string): number {
    const cost = annual / 12;
    let gross = cost;
    for (let i = 0; i < 5; i++) {
        const pf = s.pfEnabled ? PF_RATE * pfWage(gross * (s.basicPercent / 100), s.pfCapped, month) : 0;
        const esi = s.esiEnabled && gross <= ESI_GROSS_LIMIT ? ESI_EMPLOYER_RATE * gross : 0;
        gross = cost - pf - esi;
    }
    return gross;
}

const positive = (lines: PayLine[]) => lines.filter(l => l.amount > 0);
const amountOf = (lines: PayLine[], code: string) => lines.find(l => l.code === code)?.amount ?? 0;

export const indiaPack: PayrollPack<Settings> = {
    id: "IN",
    country: "IN",
    currency: "INR",
    name: "India",
    coverage: {
        calculates: "Basic, HRA and special allowance; provident fund and pension; ESI; professional tax for Andhra Pradesh, Gujarat, Karnataka, Maharashtra, Telangana and West Bengal; and an estimate of income tax (TDS) for each month.",
        leavesOut: "Investment declarations, previous employment, perquisites, bonuses, arrears, senior citizen slabs, the surcharge above ₹50 lakh, gratuity, labour welfare fund, and professional tax in other states. Provident fund is charged on basic pay, so check it if allowances are more than half of pay.",
        taxYear: "2026-27",
        reviewed: "2026-12-23",
    },
    amount: { label: "Yearly cost to company", help: "Includes the employer’s provident fund and ESI, which are taken out before gross pay." },
    settings: [
        { key: "basicPercent", label: "Basic, % of gross", type: "percent", default: 50 },
        { key: "hraPercent", label: "HRA, % of basic", type: "percent", default: 40 },
        { key: "taxRegime", label: "Tax regime", type: "select", default: "NEW", options: [{ value: "NEW", label: "New" }, { value: "OLD", label: "Old" }] },
        { key: "ptState", label: "Professional tax state", type: "select", default: "NONE", options: [...STATES], help: "The state they work in. Choose None if it has no professional tax or isn’t listed." },
        { key: "pfEnabled", label: "Provident fund", type: "boolean", default: true },
        { key: "pfCapped", label: "Limit provident fund to the wage ceiling", type: "boolean", default: true, help: "₹25,000 a month since 17 September 2026, ₹15,000 before." },
        { key: "epsMember", label: "Pension scheme (EPS) member", type: "boolean", default: true, help: "Turn off for people who aren’t eligible. The employer’s full share then goes to provident fund." },
        { key: "esiEnabled", label: "ESI", type: "boolean", default: true, help: "Applies up to ₹21,000 gross a month." },
    ],
    schema,
    identifiers: [
        { key: "pan", label: "PAN", kind: "tax", pattern: "^[A-Z]{5}[0-9]{4}[A-Z]$", rule: "looks like ABCDE1234F", uppercase: true },
        { key: "uan", label: "UAN", kind: "tax", pattern: "^[0-9]{12}$", rule: "has 12 digits" },
        { key: "bankAccount", label: "Bank account", kind: "bank", pattern: "^[0-9]{6,18}$", rule: "has 6 to 18 digits" },
        { key: "ifsc", label: "IFSC", kind: "bank", pattern: "^[A-Z]{4}0[A-Z0-9]{6}$", rule: "looks like HDFC0001234", uppercase: true },
    ],
    calculate({ annualAmount, settings: s, month, daysInMonth, unpaidDays }) {
        const monthlyGross = monthlyGrossOf(annualAmount, s, month);
        const factor = Math.max(0, daysInMonth - unpaidDays) / daysInMonth;
        const basicFull = monthlyGross * (s.basicPercent / 100);
        const hraFull = basicFull * (s.hraPercent / 100);
        const basic = Math.round(basicFull * factor);
        const hra = Math.round(hraFull * factor);
        const special = Math.round(Math.max(0, monthlyGross - basicFull - hraFull) * factor);
        const gross = basic + hra + special;

        const wage = pfWage(basic, s.pfCapped, month);
        const pf = s.pfEnabled ? Math.round(PF_RATE * wage) : 0;
        const eps = s.pfEnabled && s.epsMember ? Math.round(EPS_RATE * pfWage(basic, true, month)) : 0;
        const esi = s.esiEnabled && monthlyGross <= ESI_GROSS_LIMIT;
        const yearly = monthlyGross * 12;

        const earnings = [
            { code: "BASIC", label: "Basic", amount: basic },
            { code: "HRA", label: "House rent allowance", amount: hra },
            { code: "SPECIAL", label: "Special allowance", amount: special },
        ];
        const deductions = positive([
            { code: "PF", label: "Provident fund", amount: pf },
            { code: "ESI", label: "ESI", amount: esi ? Math.ceil(ESI_EMPLOYEE_RATE * gross) : 0 },
            { code: "PT", label: "Professional tax", amount: gross > 0 ? professionalTax(s.ptState, monthlyGross, Number(month.slice(5))) : 0 },
            { code: "TDS", label: "Income tax (TDS)", amount: gross > 0 ? Math.round(annualIncomeTax(yearly, s.taxRegime) / 12) : 0 },
        ]);
        const employerContributions = positive([
            { code: "EPF", label: "Employer provident fund", amount: pf - eps },
            { code: "EPS", label: "Employer pension (EPS)", amount: eps },
            { code: "ESI_ER", label: "Employer ESI", amount: esi ? Math.ceil(ESI_EMPLOYER_RATE * gross) : 0 },
        ]);

        const warnings: string[] = [];
        if (month < RATES_FROM || month > RATES_TO) warnings.push("The income tax rates weren’t checked for this month. They are the 2026-27 rates.");
        if (yearly > 5000000) warnings.push("Pay is above ₹50 lakh a year. Income tax doesn’t include the surcharge.");
        if (month >= "2025-12" && s.pfEnabled && s.basicPercent < 50) warnings.push("Basic is under half of gross. Provident fund may be due on more than basic pay.");
        if ((month === "2026-09" || month === "2026-10") && s.pfEnabled && s.pfCapped && basicFull > 15000) {
            warnings.push("The provident fund ceiling rose to ₹25,000 on 17 September 2026. The employer’s share is part of the yearly cost, so gross pay goes down unless you raise it. Check whether you may do that.");
        }
        return { monthlyGross, earnings, deductions, employerContributions, gross, totalDeductions: sumLines(deductions), totalEmployer: sumLines(employerContributions), warnings };
    },
    exports: [{
        id: "statutory",
        label: "PF, ESI and tax register",
        rows: slips => [
            ["employee_id", "name", "email", "department", "paid_days", "lop_days", "basic", "hra", "special", "gross", "pf", "esi", "pt", "tds", "reimbursements", "net", "employer_epf", "employer_eps", "employer_esi"],
            ...slips.map(p => [
                p.employeeId, p.name, p.email, p.department, p.paidDays, p.unpaidDays,
                amountOf(p.earnings, "BASIC"), amountOf(p.earnings, "HRA"), amountOf(p.earnings, "SPECIAL"), p.gross,
                amountOf(p.deductions, "PF"), amountOf(p.deductions, "ESI"), amountOf(p.deductions, "PT"), amountOf(p.deductions, "TDS"),
                p.reimbursements, p.net,
                amountOf(p.employerContributions, "EPF"), amountOf(p.employerContributions, "EPS"), amountOf(p.employerContributions, "ESI_ER"),
            ]),
        ],
    }],
};
