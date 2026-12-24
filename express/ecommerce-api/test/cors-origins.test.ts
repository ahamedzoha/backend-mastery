import { afterEach, describe, expect, it, vi } from "vitest";
import { corsOrigins } from "../src/lib/cors-origins.js";

afterEach(() => vi.unstubAllEnvs());

describe("corsOrigins", () => {
  it("reads a comma-separated list and drops paths", () => {
    vi.stubEnv("CORS_ORIGINS", " https://a.example/ , http://localhost:3003");
    expect(corsOrigins()).toEqual([
      "https://a.example",
      "http://localhost:3003",
    ]);
  });

  it("is empty when unset, and refuses anything that isn't a URL", () => {
    vi.stubEnv("CORS_ORIGINS", "");
    expect(corsOrigins()).toEqual([]);
    vi.stubEnv("CORS_ORIGINS", "*");
    expect(corsOrigins).toThrow();
  });
});
