import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { decodeJwt, exportJWK, generateKeyPair, SignJWT } from "jose";

/** A stand-in for the week 2 auth service: publishes a public key, answers /auth/me, signs tokens. */
export async function startFakeAuthService() {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const jwk = {
    ...(await exportJWK(publicKey)),
    kid: "test-key",
    alg: "RS256",
  };

  const server = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url === "/.well-known/jwks.json") {
      res.end(JSON.stringify({ keys: [jwk] }));
    } else {
      const { sub } = decodeJwt(
        req.headers.authorization!.slice("Bearer ".length),
      );
      res.end(JSON.stringify({ id: Number(sub), name: `User ${sub}` }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));

  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    jwk,
    /** An access token like the real service issues. `key` can swap in someone else's private key. */
    token: (userId: number, expiresInSeconds = 900, key = privateKey) =>
      new SignJWT({ role: "CUSTOMER" })
        .setProtectedHeader({ alg: "RS256", kid: jwk.kid })
        .setSubject(String(userId))
        .setIssuedAt()
        .setExpirationTime(Math.floor(Date.now() / 1000) + expiresInSeconds)
        .sign(key),
    close: () => server.close(),
  };
}
