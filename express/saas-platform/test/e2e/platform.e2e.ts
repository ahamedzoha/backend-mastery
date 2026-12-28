import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { RequestListener } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuth } from "../../src/auth/app.js";
import { createGateway } from "../../src/gateway/app.js";
import { proxyTo } from "../../src/gateway/proxy.js";
import { createProducts } from "../../src/products/app.js";
import { prisma } from "../../src/shared/db.js";
import { createService } from "../../src/shared/service.js";

// The real services on random ports, talking to each other over HTTP.
const servers: Server[] = [];
async function listen(app: RequestListener) {
  const server = createServer(app);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://localhost:${port}` };
}
const stop = (server: Server) =>
  new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });

let gateway: string;
let authUrl: string;
let products: { server: Server; url: string };

async function call(
  path: string,
  options: { token?: string; body?: unknown } = {},
) {
  const res = await fetch(gateway + path, {
    method: options.body === undefined ? "GET" : "POST",
    headers: {
      "content-type": "application/json",
      ...(options.token && { authorization: `Bearer ${options.token}` }),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return { status: res.status, body: await res.json(), headers: res.headers };
}

async function newUser() {
  const { body } = await call("/auth/register", {
    body: {
      email: `${crypto.randomUUID()}@example.com`,
      password: "correct-horse-battery",
      name: "Ada",
    },
  });
  return { token: body.accessToken as string, user: body.user };
}

beforeAll(async () => {
  authUrl = (await listen(createAuth())).url;
  products = await listen(createProducts(authUrl));
  gateway = (
    await listen(createGateway({ auth: authUrl, products: products.url }))
  ).url;
});
afterAll(async () => {
  await Promise.all(servers.map(stop));
  await prisma.$disconnect();
});

describe("through the gateway", () => {
  it("registers, logs in, and never shows the password hash", async () => {
    const { user, token } = await newUser();
    expect(user).not.toHaveProperty("passwordHash");
    expect((await call("/auth/me", { token })).body.id).toBe(user.id);
    const login = (password: string) =>
      call("/auth/login", { body: { email: user.email, password } });
    expect((await login("correct-horse-battery")).status).toBe(200);
    expect((await login("wrong")).body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("creates a product as the user in a token from another service", async () => {
    const { token, user } = await newUser();
    const created = await call("/products", {
      token,
      body: { name: "Desk", priceCents: 12900 },
    });
    expect(created.status).toBe(201);
    expect(created.body.createdBy).toBe(user.id);
    const list = await call("/products", { token });
    expect(list.body).toContainEqual(created.body);
  });

  it("gives every request one id, and ignores an id from outside", async () => {
    const res = await fetch(`${gateway}/products`, {
      headers: { "x-request-id": "fake" },
    });
    expect(res.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("doesn't expose the services' internal paths", async () => {
    expect((await call("/.well-known/jwks.json")).status).toBe(404);
    expect((await fetch(`${authUrl}/.well-known/jwks.json`)).status).toBe(200);
  });
});

describe("tokens", () => {
  it("are checked by the service itself, not only at the gateway", async () => {
    const direct = await fetch(`${products.url}/products`, {
      headers: { "x-user-id": "1" },
    });
    expect(direct.status).toBe(401);
    const forged = await call("/products", { token: "not.a.token" });
    expect(forged.body.error.code).toBe("INVALID_TOKEN");
  });
});

describe("when a service is in trouble", () => {
  it("down: 503 for its routes, everything else keeps working", async () => {
    const doomed = await listen(createProducts(authUrl));
    const front = await listen(
      createGateway({ auth: authUrl, products: doomed.url }),
    );
    await stop(doomed.server);
    const res = await fetch(`${front.url}/products`);
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("SERVICE_UNAVAILABLE");
    expect((await fetch(`${front.url}/auth/me`)).status).toBe(401);
    expect((await fetch(`${front.url}/health`)).status).toBe(200);
  });

  it("silent: 504 instead of hanging", async () => {
    const silent = await listen(() => {});
    const front = await listen(
      createService("gateway", (app) => {
        app.use("/slow", proxyTo("slow", silent.url, 200));
      }),
    );
    const res = await fetch(`${front.url}/slow`);
    expect(res.status).toBe(504);
    expect((await res.json()).error.code).toBe("SERVICE_TIMEOUT");
  });
});

describe("the proxy", () => {
  it("passes bodies through byte for byte, both ways", async () => {
    const echo = await listen((req, res) => {
      res.writeHead(201, { "content-type": "application/octet-stream" });
      req.pipe(res);
    });
    const front = await listen(
      createService("gateway", (app) => {
        app.use("/echo", proxyTo("echo", echo.url));
      }),
    );
    // Not valid JSON or UTF-8, and big enough to need many chunks.
    const bytes = crypto.getRandomValues(new Uint8Array(60_000));
    const big = Buffer.concat(Array(20).fill(bytes));
    const res = await fetch(`${front.url}/echo`, { method: "POST", body: big });
    expect(res.status).toBe(201);
    expect(Buffer.from(await res.arrayBuffer()).equals(big)).toBe(true);
  });

  it("breaks the client's download when the service dies halfway", async () => {
    const dying = await listen((_req, res) => {
      res.write("first half");
      setTimeout(() => res.destroy(), 50);
    });
    const front = await listen(
      createService("gateway", (app) => {
        app.use("/dying", proxyTo("dying", dying.url));
      }),
    );
    const res = await fetch(`${front.url}/dying`);
    await expect(res.text()).rejects.toThrow();
  });
});
