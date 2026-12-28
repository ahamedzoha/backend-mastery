import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createAuth } from "../../src/auth/app.js";
import { prisma as authDb } from "../../src/auth/db.js";
import { createGateway } from "../../src/gateway/app.js";
import { createProducts } from "../../src/products/app.js";
import { prisma as productsDb } from "../../src/products/db.js";

// The real services on random ports, talking to each other over HTTP.
const servers: Server[] = [];

export async function listen(app: RequestListener) {
  const server = createServer(app);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://localhost:${port}` };
}

export const stop = (server: Server) =>
  new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });

export async function startPlatform() {
  const auth = await listen(createAuth());
  const products = await listen(createProducts(auth.url));
  const gateway = await listen(
    createGateway({ auth: auth.url, products: products.url }),
  );

  async function call(
    path: string,
    options: { token?: string; body?: unknown; method?: string } = {},
  ) {
    const {
      token,
      body,
      method = body === undefined ? "GET" : "POST",
    } = options;
    const res = await fetch(gateway.url + path, {
      method,
      headers: {
        "content-type": "application/json",
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return {
      status: res.status,
      body: text ? JSON.parse(text) : null,
      headers: res.headers,
    };
  }

  const person = (name: string) => ({
    email: `${crypto.randomUUID()}@example.com`,
    password: "correct-horse-battery",
    name,
  });

  /** Signs up a new company and returns its owner. */
  async function newCompany(company = "Acme") {
    const { body } = await call("/auth/register", {
      body: { ...person("Ada"), company },
    });
    return { token: body.accessToken as string, user: body.user };
  }

  return { auth, products, gateway, call, newCompany, person };
}

export async function stopPlatform() {
  await Promise.all(servers.map(stop));
  await Promise.all([authDb.$disconnect(), productsDb.$disconnect()]);
}
