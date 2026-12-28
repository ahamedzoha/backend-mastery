import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type INestApplication, Logger } from '@nestjs/common';
import { AuthModule } from '../src/auth/auth.module.js';
import { GatewayModule } from '../src/gateway/gateway.module.js';
import { ProductsModule } from '../src/products/products.module.js';
import { createService } from '../src/shared/service.js';

// Nest logs every module and request; only show what goes wrong.
Logger.overrideLogger(['error', 'fatal']);

// The real services on random ports, talking to each other over HTTP.
const apps: INestApplication[] = [];
const fakes: Server[] = [];

async function listen(...service: Parameters<typeof createService>) {
  const app = await createService(...service);
  apps.push(app);
  await app.listen(0);
  const { port } = app.getHttpServer().address() as AddressInfo;
  return `http://localhost:${port}`;
}
const listenGateway = (urls: Parameters<typeof GatewayModule.register>[0]) =>
  listen('gateway', GatewayModule.register(urls), { isGateway: true });

/** A stand-in for a service that misbehaves in a way the real ones don't. */
async function listenFake(handler: RequestListener) {
  const server = createServer(handler);
  fakes.push(server);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  return `http://localhost:${(server.address() as AddressInfo).port}`;
}

let gateway: string;
let authUrl: string;
let productsUrl: string;

async function call(
  path: string,
  options: { token?: string; body?: unknown } = {},
) {
  const res = await fetch(gateway + path, {
    method: options.body === undefined ? 'GET' : 'POST',
    headers: {
      'content-type': 'application/json',
      ...(options.token && { authorization: `Bearer ${options.token}` }),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return { status: res.status, body: (await res.json()) as any };
}

async function newUser() {
  const email = `${crypto.randomUUID()}@example.com`;
  const { body } = await call('/auth/register', {
    body: { email, password: 'correct-horse-battery', name: 'Ada' },
  });
  return { token: body.accessToken as string, user: body.user };
}

beforeAll(async () => {
  authUrl = await listen('auth', AuthModule);
  productsUrl = await listen('products', ProductsModule.register(authUrl));
  gateway = await listenGateway({ auth: authUrl, products: productsUrl });
});
afterAll(async () => {
  for (const server of fakes) {
    server.close();
    server.closeAllConnections();
  }
  await Promise.all(apps.map((app) => app.close()));
});

describe('through the gateway', () => {
  it('registers, logs in, and never shows the password hash', async () => {
    const { user, token } = await newUser();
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
    const { user } = await newUser();
    const register = (email: string) =>
      call('/auth/register', {
        body: { email, password: 'correct-horse-battery', name: 'Ada' },
      });
    const taken = await register(user.email);
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('ALREADY_EXISTS');
    const bad = await register('not-an-email');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION');
  });

  it('creates a product as the user in a token from another service', async () => {
    const { token, user } = await newUser();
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
    const direct = await fetch(`${productsUrl}/products`, {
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
