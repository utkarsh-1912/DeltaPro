/** Microsoft's shared tenant for personal accounts. It is not one company's directory. */
const MSA_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";

/** True when the Entra issuer names one company's tenant instead of "common", "organizations" or "consumers". */
export function isSingleTenantIssuer(issuer: string | null | undefined): boolean {
    const tenant = issuer?.match(/^https:\/\/login\.microsoftonline\.com\/([0-9a-f-]{36})(\/|$)/i)?.[1]?.toLowerCase();
    return !!tenant && tenant !== MSA_TENANT;
}

/**
 * Has the identity provider proven that this person owns the email it reports?
 * Accounts are matched by email, so an unproven one must never link to, or create, an account.
 * Entra lets any tenant put any address in the email claim, so it counts only when sign-in is
 * limited to one configured tenant, or Microsoft marks the domain owner as verified (xms_edov).
 */
export function ssoEmailIsVerified(provider: string, profile: Record<string, unknown> | null | undefined, entraIssuer = process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER): boolean {
    const yes = (v: unknown) => v === true || v === 1 || v === "1" || v === "true";
    if (provider === "google") return yes(profile?.email_verified);
    if (provider === "microsoft-entra-id") return isSingleTenantIssuer(entraIssuer) || yes(profile?.xms_edov);
    return false;
}
