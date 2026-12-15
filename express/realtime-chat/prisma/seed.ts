import { prisma } from "../src/lib/db.js";

// Two rooms to start with. Safe to run more than once.
for (const name of ["general", "random"]) {
  await prisma.room.upsert({ where: { name }, update: {}, create: { name } });
}
console.log(`Seeded: ${await prisma.room.count()} rooms`);
await prisma.$disconnect();
