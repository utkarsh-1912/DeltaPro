import { publicRoute } from "@/lib/api";
import { health } from "@/services/jobs";

export const dynamic = "force-dynamic";

/** 200 when the database answers and every scheduled job is on time, otherwise 503. No private data. */
export const GET = publicRoute(async () => {
    const state = await health();
    return Response.json(state, { status: state.ok ? 200 : 503 });
});
