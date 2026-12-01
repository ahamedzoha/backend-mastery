import cors from "cors";
import express from "express";
import helmet from "helmet";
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
  app.use(cors({ exposedHeaders: ["Retry-After"] }));
  app.use(express.json());

  app.use("/health", healthRouter);
  app.use("/auth", authRouter);
  app.use("/admin", adminRouter);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
