import jwt from "jsonwebtoken";
import { z } from "zod";
import { AppError } from "./errors.js";

export type Role = "CUSTOMER" | "ADMIN";
export type AuthUser = { id: number; role: Role };

// The access tokens come from the week 2 auth service. This app shares its JWT_SECRET,
// so it can verify them itself, with no call to the auth service per request.
const tokenPayload = z.object({
  sub: z.coerce.number().int().positive(),
  role: z.enum(["CUSTOMER", "ADMIN"]),
  exp: z.number(),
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

/** The user behind a valid access token, plus when it expires (seconds since the epoch). */
export function verifyToken(token: string): AuthUser & { exp: number } {
  const secret = jwtSecret();
  try {
    const payload = tokenPayload.parse(
      jwt.verify(token, secret, { algorithms: ["HS256"] }),
    );
    return { id: payload.sub, role: payload.role, exp: payload.exp };
  } catch {
    throw new AppError(401, "INVALID_TOKEN", "Token is invalid or expired");
  }
}
