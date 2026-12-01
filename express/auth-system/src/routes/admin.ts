import { type Request, Router } from "express";
import { z } from "zod";
import { type Prisma, Role } from "../generated/prisma/client.js";
import { prisma } from "../lib/db.js";
import { AppError } from "../lib/errors.js";
import { revokeAllSessions } from "../lib/refresh-tokens.js";
import { idParams } from "../lib/validation.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";

const listQuery = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  role: z.enum(Role).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

const roleBody = z.object({ role: z.enum(Role) });

// Admins can't demote or delete themselves. That keeps at least one admin around:
// only another admin can remove an admin, and that one stays.
function forbidSelf(req: Request, id: number) {
  if (req.user!.id === id) {
    throw new AppError(
      409,
      "CANNOT_MODIFY_SELF",
      "Admins can't change their own role or delete their own account",
    );
  }
}

export const adminRouter = Router();

// Every route in this router needs a logged-in admin.
// The role comes from the access token, so a demoted admin keeps access until it expires (15m max).
adminRouter.use(requireAuth, requireAdmin);

adminRouter.get("/users", async (req, res) => {
  const { q, role, page, pageSize } = listQuery.parse(req.query);
  const where: Prisma.UserWhereInput = {
    role,
    OR: q
      ? [
          { email: { contains: q, mode: "insensitive" } },
          { name: { contains: q, mode: "insensitive" } },
        ]
      : undefined,
  };
  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { id: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.user.count({ where }),
  ]);
  res.json({
    data: users,
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
  });
});

adminRouter.get("/users/:id", async (req, res) => {
  const { id } = idParams.parse(req.params);
  // Unknown id: findUniqueOrThrow raises P2025, which the error handler turns into 404.
  const { _count, ...user } = await prisma.user.findUniqueOrThrow({
    where: { id },
    include: {
      _count: {
        // Rotation revokes the old token, so each live session has exactly one live token.
        select: {
          refreshTokens: {
            where: { revokedAt: null, expiresAt: { gt: new Date() } },
          },
        },
      },
    },
  });
  res.json({ ...user, activeSessions: _count.refreshTokens });
});

// The new role reaches the user's next access token: /auth/refresh reads the role from the database.
adminRouter.patch("/users/:id", async (req, res) => {
  const { id } = idParams.parse(req.params);
  const { role } = roleBody.parse(req.body);
  forbidSelf(req, id);
  const user = await prisma.user.update({ where: { id }, data: { role } });
  res.json(user);
});

// Force a logout everywhere, e.g. for a stolen laptop or a demoted admin.
adminRouter.delete("/users/:id/sessions", async (req, res) => {
  const { id } = idParams.parse(req.params);
  await prisma.user.findUniqueOrThrow({ where: { id }, select: { id: true } });
  await revokeAllSessions(id);
  res.status(204).end();
});

// Refresh and email tokens go too (onDelete: Cascade in the schema).
adminRouter.delete("/users/:id", async (req, res) => {
  const { id } = idParams.parse(req.params);
  forbidSelf(req, id);
  await prisma.user.delete({ where: { id } });
  res.status(204).end();
});
