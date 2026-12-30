import {
  listenFake,
  listenGateway,
  startPlatform,
  stopPlatform,
} from './harness.js';

let platform: Awaited<ReturnType<typeof startPlatform>>;
let call: typeof platform.call;
let gateway: string;
let authUrl: string;

beforeAll(async () => {
  platform = await startPlatform();
  ({ call, gateway } = platform);
  authUrl = platform.auth.url;
});
afterAll(stopPlatform);

describe('through the gateway', () => {
  it('registers, logs in, and never shows the password hash', async () => {
    const { user, token } = await platform.newCompany();
    expect(user.id).toEqual(expect.any(Number));
    expect(user).not.toHaveProperty('passwordHash');
    expect((await call('/auth/me', { token })).body).toEqual(user);
    const login = (password: string) =>
      call('/auth/login', { body: { email: user.email, password } });
    const good = await login('correct-horse-battery');
    expect(good.status).toBe(200);
    expect(good.body.user).toEqual(user);
    expect((await login('wrong')).body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('refuses a taken email and bad input with the right codes', async () => {
    const { user } = await platform.newCompany();
    const register = (email: string) =>
      call('/auth/register', {
        body: { ...platform.person('Ada'), company: 'Acme', email },
      });
    const taken = await register(user.email);
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('ALREADY_EXISTS');
    const bad = await register('not-an-email');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION');
  });

  it('creates a product as the user in a token from another service', async () => {
    const { token, user } = await platform.newCompany();
    const created = await call('/products', {
      token,
      body: { name: 'Desk', priceCents: 12900 },
    });
    expect(created.status).toBe(201);
    expect(created.body.createdBy).toBe(user.id);
    const list = await call('/products', { token });
    expect(list.body).toContainEqual(created.body);
  });

  it('gives every request one id, and ignores an id from outside', async () => {
    const res = await fetch(`${gateway}/products`, {
      headers: { 'x-request-id': 'fake' },
    });
    expect(res.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("doesn't expose the services' internal paths", async () => {
    expect((await call('/.well-known/jwks.json')).status).toBe(404);
    expect((await fetch(`${authUrl}/.well-known/jwks.json`)).status).toBe(200);
  });
});

describe('tokens', () => {
  it('are checked by the service itself, not only at the gateway', async () => {
    const direct = await fetch(`${platform.products.url}/products`, {
      headers: { 'x-user-id': '1' },
    });
    expect(direct.status).toBe(401);
    const forged = await call('/products', { token: 'not.a.token' });
    expect(forged.body.error.code).toBe('INVALID_TOKEN');
  });
});

describe('when a service is in trouble', () => {
  it('down: 503 for its routes, everything else keeps working', async () => {
    // Port 1 is never in use. A port we had just closed could be taken by another server.
    const front = await listenGateway({
      auth: authUrl,
      products: 'http://127.0.0.1:1',
    });
    const res = await fetch(`${front}/products`);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({
      error: { code: 'SERVICE_UNAVAILABLE' },
    });
    expect((await fetch(`${front}/auth/me`)).status).toBe(401);
    expect((await fetch(`${front}/health`)).status).toBe(200);
  });

  it('silent: 504 instead of hanging', async () => {
    const silent = await listenFake(() => {});
    const front = await listenGateway({
      auth: authUrl,
      products: silent,
      timeoutMs: 200,
    });
    const res = await fetch(`${front}/products`);
    expect(res.status).toBe(504);
    expect(await res.json()).toMatchObject({
      error: { code: 'SERVICE_TIMEOUT' },
    });
  });
});

describe('the proxy', () => {
  it('passes bodies through byte for byte, both ways', async () => {
    const echo = await listenFake((req, res) => {
      res.writeHead(201, { 'content-type': 'application/octet-stream' });
      req.pipe(res);
    });
    const front = await listenGateway({ auth: authUrl, products: echo });
    // Says it's JSON but isn't, and big enough to need many chunks: a body parser would refuse it.
    const bytes = crypto.getRandomValues(new Uint8Array(60_000));
    const big = Buffer.concat(Array(20).fill(bytes));
    const res = await fetch(`${front}/products/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: big,
    });
    expect(res.status).toBe(201);
    expect(Buffer.from(await res.arrayBuffer()).equals(big)).toBe(true);
  });

  it("breaks the client's download when the service dies halfway", async () => {
    const dying = await listenFake((_req, res) => {
      res.write('first half');
      setTimeout(() => res.destroy(), 50);
    });
    const front = await listenGateway({ auth: authUrl, products: dying });
    const res = await fetch(`${front}/products`);
    await expect(res.text()).rejects.toThrow();
  });
});
