import NextAuth from "next-auth"
import { authConfig } from "./auth.config"
import { PUBLIC_PAGES, SIGNED_OUT_ONLY } from "@/lib/public-routes"

// Routes that authenticate callers themselves (signatures, bearer tokens) or are public.
const SELF_AUTHENTICATED_API = ["/api/auth", "/api/hooks", "/api/billing/webhook", "/api/cron", "/api/scim", "/api/health", "/api/mcp", "/api/oauth/token", "/api/oauth/revoke"];

/** Next.js 16 proxy (formerly middleware): keeps signed-out visitors on public pages. Handlers still enforce access. */
export default NextAuth(authConfig).auth((req) => {
    const isLoggedIn = !!req.auth;
    const { nextUrl } = req;
    const path = nextUrl.pathname;

    if (path.startsWith("/api")) {
        if (SELF_AUTHENTICATED_API.some(p => path === p || path.startsWith(p + "/"))) return null;
        if (!isLoggedIn) return Response.json({ error: "Unauthorized" }, { status: 401 });
        return null; // handlers enforce roles
    }

    if (SIGNED_OUT_ONLY.includes(path)) {
        return isLoggedIn ? Response.redirect(new URL('/dashboard', nextUrl)) : null;
    }

    if (!isLoggedIn && !PUBLIC_PAGES.includes(path)) {
        const from = path + (nextUrl.search || "");
        return Response.redirect(new URL(`/login?from=${encodeURIComponent(from)}`, nextUrl));
    }

    return null;
})

export const config = {
    matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|icon-192.png|icon-512.png|icon-maskable.png|manifest.webmanifest|sw.js|\\.well-known/).*)'],
}
