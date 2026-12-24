import cors from "cors";
import express from "express";
import helmet from "helmet";
import { corsOrigins } from "./lib/cors-origins.js";
import { signingKeys } from "./lib/signing-keys.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import { healthRouter } from "./routes/health.js";
import { adminRouter } from "./routes/admin.js";
import { authRouter } from "./routes/auth.js";

export function createApp() {
  const app = express();

  // Behind a reverse proxy (Coolify's Traefik), every request comes from the proxy's IP, so the
  // login limiter would count all users as one. TRUST_PROXY=1 makes Express read the client IP from
  // the X-Forwarded-For header the proxy adds (one hop). Leave it unset without a proxy:
  // then anyone could send that header and pick their own IP.
  const proxyHops = Number(process.env.TRUST_PROXY ?? 0);
  if (proxyHops > 0) app.set("trust proxy", proxyHops);

  app.use(helmet());
  // Browsers hide most response headers from JavaScript; expose the one the 429 sets.
  app.use(cors({ origin: corsOrigins(), exposedHeaders: ["Retry-After"] }));
  app.use(express.json());

  app.use("/health", healthRouter);
  // The public key, in the standard place. Other services (the chat apps) verify our tokens with it.
  app.get("/.well-known/jwks.json", (_req, res) => {
    res.set("Cache-Control", "public, max-age=300").json(signingKeys().jwks);
  });
  app.use("/auth", authRouter);
  app.use("/admin", adminRouter);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
