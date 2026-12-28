import express from "express";
import { createLocalJWKSet, SignJWT } from "jose";
import { z } from "zod";
import { AppError } from "../shared/errors.js";
import { createService } from "../shared/service.js";
import { type AuthUser, requireAuth, requireOwner } from "../shared/tokens.js";
import { prisma } from "./db.js";
import { hashPassword, verifyPassword } from "./passwords.js";
import { signingKeys } from "./signing-keys.js";

const memberBody = z.object({
  email: z.email().toLowerCase(),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(100),
});

const registerBody = memberBody.extend({
  company: z.string().trim().min(1).max(100),
});

const loginBody = z.object({
  email: z.email().toLowerCase(),
  password: z.string().min(1).max(128),
});

// The tenant is in the token, signed. No service ever reads it from a URL, a header or a body,
// where the caller could put any company's id.
function signToken({ id, tenantId, role }: AuthUser) {
  const { privateKey, kid } = signingKeys();
  return new SignJWT({ tenantId, role })
    .setProtectedHeader({ alg: "RS256", kid })
    .setSubject(String(id))
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
}

export const createAuth = () =>
  createService("auth", (app) => {
    const { jwks } = signingKeys();
    const loggedIn = requireAuth(createLocalJWKSet(jwks));
    app.use(express.json());

    // The public key the other services verify our tokens with.
    app.get("/.well-known/jwks.json", (_req, res) => {
      res.json(jwks);
    });

    // Signing up creates a company, with this user as its owner.
    app.post("/auth/register", async (req, res) => {
      const { company, password, ...rest } = registerBody.parse(req.body);
      const user = await prisma.user.create({
        data: {
          ...rest,
          passwordHash: await hashPassword(password),
          role: "OWNER",
          // In the same transaction, so a taken email doesn't leave an empty company behind.
          tenant: { create: { name: company } },
        },
        include: { tenant: true },
      });
      res.status(201).json({ accessToken: await signToken(user), user });
    });

    app.post("/auth/login", async (req, res) => {
      const { email, password } = loginBody.parse(req.body);
      const user = await prisma.user.findUnique({
        where: { email },
        omit: { passwordHash: false },
        include: { tenant: true },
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
      res.json({ accessToken: await signToken(user), user: safeUser });
    });

    app.get("/auth/me", loggedIn, async (req, res) => {
      const user = await prisma.user.findUnique({
        where: { id: req.user!.id },
        include: { tenant: true },
      });
      if (!user) throw new AppError(404, "NOT_FOUND", "User not found");
      res.json(user);
    });

    // No row-level security on users: logging in has to find a user before their tenant is known.
    // So here the `where` is the only guard, and the tests check it.
    app.get("/auth/members", loggedIn, async (req, res) => {
      res.json(
        await prisma.user.findMany({
          where: { tenantId: req.user!.tenantId },
          orderBy: { id: "asc" },
        }),
      );
    });

    app.post("/auth/members", loggedIn, requireOwner, async (req, res) => {
      const { password, ...rest } = memberBody.parse(req.body);
      const member = await prisma.user.create({
        data: {
          ...rest,
          passwordHash: await hashPassword(password),
          role: "MEMBER",
          tenantId: req.user!.tenantId,
        },
      });
      res.status(201).json(member);
    });
  });
