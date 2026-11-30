import { prisma } from "../src/lib/db.js";
import { hashPassword } from "../src/lib/passwords.js";

async function main() {
  // Local dev admin. There is no API for creating admins, on purpose.
  // Already verified, so it can use every route from the start.
  await prisma.user.upsert({
    where: { email: "admin@auth.test" },
    update: {},
    create: {
      email: "admin@auth.test",
      name: "Admin",
      role: "ADMIN",
      emailVerifiedAt: new Date(),
      passwordHash: await hashPassword("admin-password"),
    },
  });
  console.log(`Seeded: ${await prisma.user.count()} users`);
}

main().finally(() => prisma.$disconnect());
