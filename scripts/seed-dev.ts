/** Fills a LOCAL database with one team, shifts and people for trying the scheduling screens. Refuses remote databases. */
import "dotenv/config";

(async () => {
    const host = new URL(process.env.DATABASE_URL ?? "postgres://none").hostname;
    if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) throw new Error("db:seed-dev only runs against a database on localhost.");
    const { rootPrisma: db } = await import("@/lib/prisma");
    const owner = await db.user.findUniqueOrThrow({ where: { email: process.argv[2] ?? "" } });
    const organizationId = owner.organizationId!;
    const team = await db.team.create({ data: { name: "Support L1", organizationId, pmId: owner.id } });
    const shift = (name: string, startTime: string, endTime: string, sequence: number, color: string, isExtreme: boolean, minTeam: number, maxTeam: number) => ({ name, startTime, endTime, sequence, color, isExtreme, minTeam, maxTeam, teamId: team.id, organizationId });
    await db.shift.createMany({ data: [shift("Morning", "06:00", "14:00", 1, "#4f46e5", false, 2, 3), shift("Evening", "14:00", "22:00", 2, "#0891b2", false, 2, 3), shift("Night", "22:00", "06:00", 3, "#d97706", true, 1, 2)] });
    const names = ["Amara Okafor", "Lena Fischer", "Mateo Rojas", "Yuki Tanaka", "Priya Nair", "Sofia Lindqvist"];
    await db.teamMember.createMany({
        data: [
            { name: owner.name ?? "You", email: owner.email!, userId: owner.id, teamId: team.id, organizationId },
            ...names.map(name => ({ name, email: `${name.split(" ")[0].toLowerCase()}@demo.example`, teamId: team.id, organizationId })),
        ],
    });
    console.log(`Created ${team.name} with 3 shifts and ${names.length + 1} people.`);
    await db.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });
