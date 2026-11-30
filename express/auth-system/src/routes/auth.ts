import { Router } from "express";
import { z } from "zod";
import { signToken } from "../lib/auth.js";
import { prisma } from "../lib/db.js";
import { AppError } from "../lib/errors.js";
import { hashPassword, verifyPassword } from "../lib/passwords.js";
import {
  issueRefreshToken,
  revokeAllSessions,
  revokeSession,
  rotateRefreshToken,
} from "../lib/refresh-tokens.js";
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

const refreshBody = z.object({ refreshToken: z.string().min(1).max(200) });

export const authRouter = Router();

authRouter.post("/register", async (req, res) => {
  const { email, password, name } = registerBody.parse(req.body);
  const passwordHash = await hashPassword(password);
  // A taken email hits the unique constraint: P2002, so 409.
  const user = await prisma.user.create({
    data: { email, passwordHash, name },
  });
  const refreshToken = await issueRefreshToken(user.id);
  res.status(201).json({ accessToken: signToken(user), refreshToken, user });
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
  // Every login starts a new session (a new token family), so each device can log out on its own.
  const refreshToken = await issueRefreshToken(user.id);
  res.json({ accessToken: signToken(user), refreshToken, user: safeUser });
});

// No bearer token needed: the access token has usually expired by the time a client calls this.
authRouter.post("/refresh", async (req, res) => {
  const { refreshToken } = refreshBody.parse(req.body);
  const { user, refreshToken: next } = await rotateRefreshToken(refreshToken);
  res.json({ accessToken: signToken(user), refreshToken: next });
});

// 204 even for an unknown token: logging out twice isn't an error.
authRouter.post("/logout", async (req, res) => {
  const { refreshToken } = refreshBody.parse(req.body);
  await revokeSession(refreshToken);
  res.status(204).end();
});

authRouter.post("/logout-all", requireAuth, async (req, res) => {
  await revokeAllSessions(req.user!.id);
  res.status(204).end();
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!user) throw new AppError(404, "NOT_FOUND", "User not found");
  res.json(user);
});
