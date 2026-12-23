import { route } from "@/lib/api";
import { rotaCsv } from "@/services/scheduling/rotas";

export const dynamic = "force-dynamic";

export const GET = route<{ id: string }>(async ({ user, params }) =>
    new Response(await rotaCsv(user, params.id), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="rota-${params.id}.csv"` } }));
