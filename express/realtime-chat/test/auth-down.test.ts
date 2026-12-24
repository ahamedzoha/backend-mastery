import request from "supertest";
import { expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";

it("answers 503, not 401, when the public key can't be fetched", async () => {
  // Port 1 refuses connections. A 401 here would make clients throw away good sessions.
  vi.stubEnv("AUTH_URL", "http://localhost:1");
  vi.spyOn(console, "error").mockImplementation(() => {});
  const part = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = `${part({ alg: "RS256", kid: "x" })}.${part({ sub: "1" })}.c2ln`;
  const res = await request(createApp())
    .get("/rooms")
    .set("authorization", `Bearer ${token}`);
  expect(res.status).toBe(503);
  expect(res.body.error.code).toBe("AUTH_UNAVAILABLE");
});
