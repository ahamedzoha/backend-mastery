import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

/**
 * A database client that works as one service's Postgres role, so it can only touch that service's
 * tables and can't get around row-level security. The tenants migration creates the roles.
 */
export function createDb(role: "saas_auth" | "saas_products") {
  const adapter = new PrismaPg({
    connectionString: process.env.DATABASE_URL,
    // Sent when connecting, so every connection in the pool starts out as this role.
    options: `-c role=${role}`,
  });
  // passwordHash is left out of every query unless one asks for it with omit: { passwordHash: false }.
  return new PrismaClient({ adapter, omit: { user: { passwordHash: true } } });
}
