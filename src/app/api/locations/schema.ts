import { z } from "zod";

export const locationSchema = z.object({
    name: z.string().trim().min(1).max(100),
    legalEntity: z.string().trim().max(200).nullable().optional(),
    country: z.string().length(2),
    currency: z.string().length(3),
    timezone: z.string().max(60),
    workDays: z.array(z.number().int()).max(7),
    officeLat: z.number().min(-90).max(90).nullable().optional(),
    officeLng: z.number().min(-180).max(180).nullable().optional(),
    allowedRadius: z.number().int().min(10).max(50000).optional(),
});
