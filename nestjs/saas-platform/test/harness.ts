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
  return { app, url: `http://localhost:${port}` };
}

export const listenGateway = async (
  urls: Parameters<typeof GatewayModule.register>[0],
) =>
  (await listen('gateway', GatewayModule.register(urls), { isGateway: true }))
    .url;

/** A stand-in for a service that misbehaves in a way the real ones don't. */
export async function listenFake(handler: RequestListener) {
  const server = createServer(handler);
  fakes.push(server);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  return `http://localhost:${(server.address() as AddressInfo).port}`;
}

export async function startPlatform() {
  const auth = await listen('auth', AuthModule);
  const products = await listen('products', ProductsModule.register(auth.url));
  const gateway = await listenGateway({
    auth: auth.url,
    products: products.url,
  });

  async function call(
    path: string,
    options: { token?: string; body?: unknown; method?: string } = {},
  ) {
    const { token, body } = options;
    const res = await fetch(gateway + path, {
      method: options.method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        'content-type': 'application/json',
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return {
      status: res.status,
      body: (text ? JSON.parse(text) : null) as any,
    };
  }

  const person = (name: string) => ({
    email: `${crypto.randomUUID()}@example.com`,
    password: 'correct-horse-battery',
    name,
  });

  /** Signs up a new company and returns its owner. */
  async function newCompany(company = 'Acme') {
    const { body } = await call('/auth/register', {
      body: { ...person('Ada'), company },
    });
    return { token: body.accessToken as string, user: body.user };
  }

  return { auth, products, gateway, call, newCompany, person };
}

export async function stopPlatform() {
  for (const server of fakes) {
    server.close();
    server.closeAllConnections();
  }
  await Promise.all(apps.map((app) => app.close()));
}
