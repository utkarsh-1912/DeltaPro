import { z } from "zod";
import { isTimezone } from "@/lib/region";

const days = z.array(z.number().int().min(0).max(6)).max(7);
export const teamSchema = z.object({
    name: z.string().trim().min(1).max(80),
    pmId: z.string().nullable().optional(),
    timezone: z.string().refine(isTimezone, "Pick a timezone from the list.").nullable().optional(),
    workDays: days.optional(),
    coverDays: days.optional(),
    limits: z.object({
        weeklyHours: z.number().min(1).max(168).optional(),
        dailyHours: z.number().min(1).max(24).optional(),
        restHours: z.number().min(0).max(24).optional(),
        nightsInARow: z.number().int().min(1).max(31).optional(),
        block: z.boolean().optional(),
    }).strict().nullable().optional(),
});
