import { z } from "zod";
import { HttpError, parseBody, route } from "@/lib/api";
import { formatDayRange, regionOf } from "@/lib/region";
import { LIMITS, enforce } from "@/server/rate-limit";
import { explainRotaInput } from "@/services/scheduling/events";
import { getRota } from "@/services/scheduling/rotas";
import { RULES } from "@/services/scheduling/engine";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({ generationId: z.string() });

/** Plain-language explanation of a generated rota using Gemini (Genkit). Needs GEMINI_API_KEY or GOOGLE_API_KEY. */
export const POST = route(async ({ req, user, org }) => {
    if (!process.env.GEMINI_API_KEY && !process.env.GOOGLE_API_KEY && !process.env.GOOGLE_GENAI_API_KEY) {
        throw new HttpError(503, "AI explanations are off. Set GEMINI_API_KEY on the server to turn them on.");
    }
    const { generationId } = await parseBody(req, schema);
    await getRota(user, generationId); // refuses teams and drafts this person may not see
    await enforce([LIMITS.assistant, user.id]);
    const input = await explainRotaInput(generationId);
    if (!input) throw new HttpError(404, "Rota not found.");
    const { gen, previous, data, shifts } = input;
    const shiftName = new Map<string, string>(shifts.map((s: { id: string; name: string }) => [s.id, s.name]));
    const prevAssignments = (previous?.assignments ?? {}) as Record<string, string | null>;

    const { explainRotaFlow } = await import("@/ai/flows/explain-rota");
    return explainRotaFlow({
        team: data.team?.name ?? "Team",
        period: formatDayRange(gen.startDate.slice(0, 10), gen.endDate.slice(0, 10), regionOf(org)),
        rules: RULES,
        shifts: shifts.map(s => ({ name: s.name, time: `${s.startTime}–${s.endTime}`, extreme: s.isExtreme, min: s.minTeam, max: s.maxTeam })),
        assignments: data.assignments.map(a => ({
            member: a.name,
            shift: a.shift?.name ?? null,
            previousShift: prevAssignments[a.memberId] ? shiftName.get(prevAssignments[a.memberId]!) ?? null : null,
            onLeave: !a.shift,
        })),
    });
});
