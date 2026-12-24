import { Logger } from '@nestjs/common';
import { TokensService } from './tokens.service.js';

it("answers AUTH_UNAVAILABLE, not INVALID_TOKEN, when the public key can't be fetched", async () => {
  // Port 1 refuses connections. A 401 here would make clients throw away good sessions.
  vi.stubEnv('AUTH_URL', 'http://localhost:1');
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  const part = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = `${part({ alg: 'RS256', kid: 'x' })}.${part({ sub: '1' })}.c2ln`;
  await expect(new TokensService().verify(token)).rejects.toMatchObject({
    code: 'AUTH_UNAVAILABLE',
  });
});
