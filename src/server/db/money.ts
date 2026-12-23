import { Prisma } from "@prisma/client";

/**
 * Money is stored as DECIMAL(14,2), so the database adds and compares it exactly. The app reads it
 * as a number: every value under 14 digits with 2 decimals survives that round trip unchanged.
 */
export const moneyExtension = Prisma.defineExtension({
    name: "money-as-number",
    result: {
        expenseClaim: { amount: { needs: { amount: true }, compute: r => Number(r.amount) } },
        asset: { cost: { needs: { cost: true }, compute: r => (r.cost === null ? null : Number(r.cost)) } },
        salaryStructure: { annualAmount: { needs: { annualAmount: true }, compute: r => Number(r.annualAmount) } },
        contractorInvoice: { total: { needs: { total: true }, compute: r => Number(r.total) } },
        payrollRun: { fxRate: { needs: { fxRate: true }, compute: r => (r.fxRate === null ? null : Number(r.fxRate)) } },
        payslip: {
            gross: { needs: { gross: true }, compute: r => Number(r.gross) },
            totalDeductions: { needs: { totalDeductions: true }, compute: r => Number(r.totalDeductions) },
            reimbursements: { needs: { reimbursements: true }, compute: r => Number(r.reimbursements) },
            net: { needs: { net: true }, compute: r => Number(r.net) },
        },
    },
});
