import { route } from "@/lib/api";
import { companyGoals } from "@/services/performance";

export const dynamic = "force-dynamic";

/** Every company goal's id and title, for choosing the goal that another one supports. */
export const GET = route(async () => companyGoals(), { feature: "performance" });
