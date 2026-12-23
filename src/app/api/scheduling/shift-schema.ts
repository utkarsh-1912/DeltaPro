import { z } from "zod";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm");

export const shiftSchema = z.object({
    name: z.string().trim().min(1).max(60),
    startTime: time,
    endTime: time,
    isExtreme: z.boolean().default(false),
    minTeam: z.number().int().min(0).max(100),
    maxTeam: z.number().int().min(0).max(100),
    color: z.string().max(40).optional(),
});
