import jwt from "jsonwebtoken";
import { z } from "zod";
import { Role } from "../generated/prisma/client.js";
import { AppError } from "./errors.js";
import { signingKeys } from "./signing-keys.js";

export type AuthUser = { id: number; role: Role };

// What we expect inside a token we signed. Checked on every request, like any other input.
const tokenPayload = z.object({
  sub: z.coerce.number().int().positive(),
  role: z.enum(Role),
});

export function signToken(user: AuthUser) {
  const { privateKey, kid } = signingKeys();
  return jwt.sign({ sub: String(user.id), role: user.role }, privateKey, {
    algorithm: "RS256",
    keyid: kid,
    expiresIn: "15m",
  });
}

export function verifyToken(token: string): AuthUser {
  const { publicKey } = signingKeys();
  try {
    const payload = tokenPayload.parse(
      jwt.verify(token, publicKey, { algorithms: ["RS256"] }),
    );
    return { id: payload.sub, role: payload.role };
  } catch {
    throw new AppError(401, "INVALID_TOKEN", "Token is invalid or expired");
  }
}
