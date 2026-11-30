import { Router } from "express";
import { z } from "zod";
import { signToken } from "../lib/auth.js";
import { prisma } from "../lib/db.js";
import { AppError } from "../lib/errors.js";
import { hashPassword, verifyPassword } from "../lib/passwords.js";
import { requireAuth } from "../middleware/auth.js";

// No role field: Zod drops unknown keys, so nobody can register themselves as ADMIN.
const registerBody = z.object({
  email: z.email().toLowerCase(),
  // argon2 has no 72-byte limit like bcrypt, but a cap stops huge passwords tying up the CPU.
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(100),
});

const loginBody = z.object({
  email: z.email().toLowerCase(),
  password: z.string().min(1).max(128),
});

export const authRouter = Router();

authRouter.post("/register", async (req, res) => {
  const { email, password, name } = registerBody.parse(req.body);
  const passwordHash = await hashPassword(password);
  // A taken email hits the unique constraint: P2002, so 409.
  const user = await prisma.user.create({
    data: { email, passwordHash, name },
  });
  res.status(201).json({ accessToken: signToken(user), user });
});

authRouter.post("/login", async (req, res) => {
  const { email, password } = loginBody.parse(req.body);
  const user = await prisma.user.findUnique({
    where: { email },
    omit: { passwordHash: false },
  });
  // Always run verify, even with no user, so both failures take the same time.
  const ok = await verifyPassword(user?.passwordHash, password);
  // Same answer for "no such user" and "wrong password", so the response doesn't reveal which emails exist.
  if (!user || !ok) {
    throw new AppError(
      401,
      "INVALID_CREDENTIALS",
      "Email or password is incorrect",
    );
  }
  const { passwordHash: _, ...safeUser } = user;
  res.json({ accessToken: signToken(user), user: safeUser });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!user) throw new AppError(404, "NOT_FOUND", "User not found");
  res.json(user);
});
