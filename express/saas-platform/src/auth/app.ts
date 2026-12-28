import express from "express";
import { createLocalJWKSet, SignJWT } from "jose";
import { z } from "zod";
import { prisma } from "../shared/db.js";
import { AppError } from "../shared/errors.js";
import { createService } from "../shared/service.js";
import { requireAuth } from "../shared/tokens.js";
import { hashPassword, verifyPassword } from "./passwords.js";
import { signingKeys } from "./signing-keys.js";

const registerBody = z.object({
  email: z.email().toLowerCase(),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(100),
});

const loginBody = z.object({
  email: z.email().toLowerCase(),
  password: z.string().min(1).max(128),
});

function signToken(userId: number) {
  const { privateKey, kid } = signingKeys();
  return new SignJWT()
    .setProtectedHeader({ alg: "RS256", kid })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
}

export const createAuth = () =>
  createService("auth", (app) => {
    const { jwks } = signingKeys();
    app.use(express.json());

    // The public key the other services verify our tokens with.
    app.get("/.well-known/jwks.json", (_req, res) => {
      res.json(jwks);
    });

    app.post("/auth/register", async (req, res) => {
      const { email, password, name } = registerBody.parse(req.body);
      const passwordHash = await hashPassword(password);
      const user = await prisma.user.create({
        data: { email, passwordHash, name },
      });
      res.status(201).json({ accessToken: await signToken(user.id), user });
    });

    app.post("/auth/login", async (req, res) => {
      const { email, password } = loginBody.parse(req.body);
      const user = await prisma.user.findUnique({
        where: { email },
        omit: { passwordHash: false },
      });
      // Always verify, even with no user, so both failures take the same time and look the same.
      const ok = await verifyPassword(user?.passwordHash, password);
      if (!user || !ok) {
        throw new AppError(
          401,
          "INVALID_CREDENTIALS",
          "Email or password is incorrect",
        );
      }
      const { passwordHash: _, ...safeUser } = user;
      res.json({ accessToken: await signToken(user.id), user: safeUser });
    });

    app.get(
      "/auth/me",
      requireAuth(createLocalJWKSet(jwks)),
      async (req, res) => {
        const user = await prisma.user.findUnique({
          where: { id: req.user!.id },
        });
        if (!user) throw new AppError(404, "NOT_FOUND", "User not found");
        res.json(user);
      },
    );
  });
