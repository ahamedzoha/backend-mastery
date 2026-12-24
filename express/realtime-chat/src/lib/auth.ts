import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import { z } from "zod";
import { AppError } from "./errors.js";

export type Role = "CUSTOMER" | "ADMIN";
export type AuthUser = { id: number; role: Role };

const tokenPayload = z.object({
  sub: z.coerce.number().int().positive(),
  role: z.enum(["CUSTOMER", "ADMIN"]),
  exp: z.number(),
});

// The week 2 auth service signs access tokens with a private key only it has. This app verifies
// them with the public key it publishes, so it holds no secret and can't mint tokens itself.
// The key is fetched on first use, cached, and fetched again when a token names a key it doesn't know.
let keySet: ReturnType<typeof createRemoteJWKSet> | undefined;
function authServiceKeys() {
  const authUrl = process.env.AUTH_URL ?? "http://localhost:3002";
  keySet ??= createRemoteJWKSet(new URL(`${authUrl}/.well-known/jwks.json`));
  return keySet;
}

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

/** The user behind a valid access token, plus when it expires (seconds since the epoch). */
export async function verifyToken(
  token: string,
): Promise<AuthUser & { exp: number }> {
  try {
    const { payload } = await jwtVerify(token, authServiceKeys(), {
      algorithms: ["RS256"],
    });
    const { sub, role, exp } = tokenPayload.parse(payload);
    return { id: sub, role, exp };
  } catch (err) {
    if (badToken.some((type) => err instanceof type)) {
      throw new AppError(401, "INVALID_TOKEN", "Token is invalid or expired");
    }
    console.error("Could not fetch the auth service's public key:", err);
    throw new AppError(
      503,
      "AUTH_UNAVAILABLE",
      "The auth service is not reachable",
    );
  }
}
