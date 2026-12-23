import { z } from "zod";

export const policySchema = z.object({
    name: z.string().trim().min(1).max(60),
    days: z.number(),
    paid: z.boolean(),
    carryOverDays: z.number(),
    active: z.boolean(),
    /** Save even if some people have already used more than the new allowance. */
    allowNegative: z.boolean().optional(),
});
