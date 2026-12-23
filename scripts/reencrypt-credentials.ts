/**
 * Rewrites connector credentials saved under the old AUTH_SECRET-derived key with
 * INTEGRATIONS_ENCRYPTION_KEY. Safe to run twice. Run before rotating AUTH_SECRET.
 */
import "dotenv/config";

(async () => {
    const { rootPrisma } = await import("@/lib/prisma");
    const { decryptJson, encryptJson, needsReencryption } = await import("@/integrations/crypto");
    encryptJson({}); // fail early when the key is missing
    const rows = await rootPrisma.integration.findMany({ where: { credentials: { not: null } }, select: { id: true, credentials: true } });
    const old = rows.filter(r => needsReencryption(r.credentials));
    for (const r of old) {
        // Conditional, so a token refreshed meanwhile isn't overwritten.
        await rootPrisma.integration.updateMany({ where: { id: r.id, credentials: r.credentials }, data: { credentials: encryptJson(decryptJson(r.credentials)) } });
    }
    console.log(`${old.length} of ${rows.length} connector credential(s) re-encrypted.`);
    await rootPrisma.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });
