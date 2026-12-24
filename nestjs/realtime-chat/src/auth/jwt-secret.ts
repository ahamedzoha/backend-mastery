/** Read when JwtModule starts, so the app refuses to start with a weak secret. */
export function jwtSecret() {
  const secret = process.env.JWT_SECRET ?? '';
  // One captured token is enough to guess a short secret offline, and then sign admin tokens.
  if (secret.length < 32) {
    throw new Error(
      'JWT_SECRET must be at least 32 characters. Generate one: openssl rand -hex 32',
    );
  }
  return secret;
}
