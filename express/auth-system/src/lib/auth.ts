import jwt from "jsonwebtoken";
import { z } from "zod";
import { Role } from "../generated/prisma/client.js";
import { AppError } from "./errors.js";

export type AuthUser = { id: number; role: Role };

// What we expect inside a token we signed. Checked on every request, like any other input.
const tokenPayload = z.object({
  sub: z.coerce.number().int().positive(),
  role: z.enum(Role),
});

// Read lazily so importing the app (e.g. in tests) doesn't require the secret.
// server.ts calls it once at startup, so the app refuses to start with a weak secret.
export function jwtSecret() {
  const secret = process.env.JWT_SECRET ?? "";
  // One captured token is enough to guess a short secret offline, and then sign admin tokens.
  if (secret.length < 32) {
    throw new Error(
      "JWT_SECRET must be at least 32 characters. Generate one: openssl rand -hex 32",
    );
  }
  return secret;
}

export function signToken(user: AuthUser) {
  return jwt.sign({ sub: String(user.id), role: user.role }, jwtSecret(), {
    expiresIn: "15m",
  });
}

export function verifyToken(token: string): AuthUser {
  const secret = jwtSecret();
  try {
    const payload = tokenPayload.parse(
      jwt.verify(token, secret, { algorithms: ["HS256"] }),
    );
    return { id: payload.sub, role: payload.role };
  } catch {
    throw new AppError(401, "INVALID_TOKEN", "Token is invalid or expired");
  }
}
