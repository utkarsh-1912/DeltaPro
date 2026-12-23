/** Moves uploaded files from the database to the bucket in STORAGE_*. Safe to run twice. */
import "dotenv/config";

(async () => {
    const { moveFilesToStorage } = await import("@/services/storage");
    const { rootPrisma } = await import("@/lib/prisma");
    console.log(`${await moveFilesToStorage()} file(s) moved.`);
    await rootPrisma.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });
