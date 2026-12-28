import type { RequestHandler } from "express";
import { errors, type JWTVerifyGetKey, jwtVerify } from "jose";
import { z } from "zod";
import { AppError } from "./errors.js";

export type AuthUser = {
  id: number;
  tenantId: number;
  role: "OWNER" | "MEMBER";
};

// Teach TypeScript that requireAuth adds req.user.
declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const tokenPayload = z.object({
  sub: z.coerce.number().int().positive(),
  tenantId: z.number().int().positive(),
  role: z.enum(["OWNER", "MEMBER"]),
});

// What makes a token bad, as opposed to not being able to fetch the key to check it with.
const badToken = [
  errors.JWSInvalid,
  errors.JWSSignatureVerificationFailed,
  errors.JWTInvalid,
  errors.JWTExpired,
  errors.JWTClaimValidationFailed,
  errors.JOSEAlgNotAllowed,
  errors.JOSENotSupported,
  errors.JWKSNoMatchingKey,
  z.ZodError,
];

/**
 * 401 unless the request has a valid access token. Every service checks the token itself instead of
 * trusting a "user id" header from the gateway: anyone who reached a service directly could send that.
 * `keys` is where to find the auth service's public key.
 */
export const requireAuth =
  (keys: JWTVerifyGetKey): RequestHandler =>
  async (req, _res, next) => {
    const header = req.get("authorization");
    if (!header?.startsWith("Bearer ")) {
      throw new AppError(401, "UNAUTHENTICATED", "Missing bearer token");
    }
    try {
      const { payload } = await jwtVerify(
        header.slice("Bearer ".length),
        keys,
        { algorithms: ["RS256"] },
      );
      const { sub, tenantId, role } = tokenPayload.parse(payload);
      req.user = { id: sub, tenantId, role };
    } catch (err) {
      if (badToken.some((type) => err instanceof type)) {
        throw new AppError(401, "INVALID_TOKEN", "Token is invalid or expired");
      }
      console.error("Could not fetch the auth service's public key:", err);
      throw new AppError(
        503,
        "SERVICE_UNAVAILABLE",
        "The auth service is not available",
      );
    }
    next();
  };
/** 403 unless the user owns their company's account. Use after requireAuth. */
export const requireOwner: RequestHandler = (req, _res, next) => {
  if (req.user?.role !== "OWNER") {
    throw new AppError(403, "FORBIDDEN", "Only the owner can do this");
  }
  next();
};
