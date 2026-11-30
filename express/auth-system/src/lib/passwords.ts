import argon2 from "argon2";

// argon2id with OWASP's minimum settings: 19 MiB of memory, 2 passes, 1 thread.
// The library default is 64 MiB, and a few logins at once would eat most of a 384 MB container.
// The hash string stores these settings and the salt, so verify() needs nothing else,
// and raising them later only affects new hashes.
// `as const` keeps `type` as the literal argon2id value; without it TypeScript widens it to number.
const options = {
  type: argon2.argon2id,
  memoryCost: 19 * 1024,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string) {
  return argon2.hash(password, options);
}

// A real hash of a random password, made once at startup. When the email doesn't exist we still
// verify against it, so "no such user" takes as long as "wrong password" and timing can't
// reveal which emails are registered.
const dummyHash = hashPassword(crypto.randomUUID());

export async function verifyPassword(
  hash: string | undefined,
  password: string,
) {
  if (!hash) {
    await argon2.verify(await dummyHash, password);
    return false;
  }
  return argon2.verify(hash, password);
}
