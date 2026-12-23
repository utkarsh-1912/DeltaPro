import type { Instrumentation } from "next";
import { log } from "@/lib/log";

/** Every uncaught server error (pages, routes, proxy) becomes one structured log line. */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
    log.error("request.uncaught", error, { path: request.path.split("?")[0], method: request.method, route: context.routePath, kind: context.routeType });
};
