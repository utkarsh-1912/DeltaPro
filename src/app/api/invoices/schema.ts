import { z } from "zod";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const invoiceSchema = z.object({
    number: z.string().trim().min(1).max(40),
    periodStart: day,
    periodEnd: day,
    currency: z.string().length(3).toUpperCase(),
    lines: z.array(z.object({
        description: z.string().trim().min(1).max(200),
        quantity: z.number().positive().max(1_000_000),
        rate: z.number().nonnegative().max(1_000_000_000),
    })).min(1).max(50),
    note: z.string().trim().max(1000).nullable().optional(),
});
