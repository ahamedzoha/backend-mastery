import { jwtSecret } from './jwt-secret.js';

afterEach(() => vi.unstubAllEnvs());

it.each(['', 'change-me', 'x'.repeat(31)])(
  'refuses a short JWT_SECRET (%j)',
  (secret) => {
    vi.stubEnv('JWT_SECRET', secret);
    expect(jwtSecret).toThrow(/at least 32 characters/);
  },
);

it('accepts 32 characters', () => {
  vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
  expect(jwtSecret()).toHaveLength(32);
});
