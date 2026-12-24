import { createHash, createPrivateKey, createPublicKey } from "node:crypto";

function load() {
  let privateKey;
  try {
    privateKey = createPrivateKey(
      Buffer.from(process.env.JWT_PRIVATE_KEY ?? "", "base64"),
    );
  } catch {
    throw new Error(`JWT_PRIVATE_KEY ${HOW}`);
  }
  if (
    privateKey.asymmetricKeyType !== "rsa" ||
    (privateKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
  ) {
    throw new Error(`JWT_PRIVATE_KEY ${HOW}`);
  }

  const publicKey = createPublicKey(privateKey);
  const { kty, n, e } = publicKey.export({ format: "jwk" });
  // The key's standard thumbprint (RFC 7638) as its id, so a new key always gets a new id and
  // other services know to fetch it.
  const kid = createHash("sha256")
    .update(JSON.stringify({ e, kty, n }))
    .digest("base64url");
  return {
    privateKey,
    publicKey,
    kid,
    // Built from the public key only, so the private parts can't end up in here.
    jwks: { keys: [{ kty, n, e, kid, alg: "RS256", use: "sig" }] },
  };
}

const HOW =
  "must be an RSA key of at least 2048 bits: base64 of its PEM. Generate one: " +
  "openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 | openssl base64 -A";

let cached: ReturnType<typeof load> | undefined;

/**
 * The key pair that signs access tokens, from JWT_PRIVATE_KEY. Only this service has the private
 * half. Others verify with the public half from /.well-known/jwks.json, so none of them can mint
 * a token. server.ts loads it once at startup, so the app refuses to start without a good key.
 */
export const signingKeys = () => (cached ??= load());
