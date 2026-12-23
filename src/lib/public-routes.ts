/** Pages a signed-out visitor may open. Shared by middleware, the client auth gate and the app shell. */
export const AUTH_PAGES = ["/login", "/signup", "/verify-email", "/forgot-password", "/reset-password"];
export const PUBLIC_PAGES = ["/", "/about", "/contact", "/privacy", "/terms", ...AUTH_PAGES];
/** Pages that make no sense once signed in. */
export const SIGNED_OUT_ONLY = ["/login", "/signup"];
