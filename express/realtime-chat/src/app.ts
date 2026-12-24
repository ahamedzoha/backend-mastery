import cors from "cors";
import express from "express";
import helmet from "helmet";
import { fileURLToPath } from "node:url";
import { corsOrigins } from "./lib/cors-origins.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import { healthRouter } from "./routes/health.js";
import { roomsRouter } from "./routes/rooms.js";

// The auth service as the browser sees it. Usually the same as AUTH_URL, but a server can
// reach the auth service on an internal address that a browser can't.
const publicAuthUrl = () =>
  process.env.PUBLIC_AUTH_URL ??
  process.env.AUTH_URL ??
  "http://localhost:3002";

// The demo page (public/), the same files as the NestJS app serves.
const publicDir = fileURLToPath(new URL("../public/", import.meta.url));

// The HTTP side: the demo page, health, rooms and message history. Socket.IO attaches to the
// same HTTP server in server.ts and handles its own /socket.io/ path before Express sees it.
export function createApp() {
  const app = express();

  app.use(
    helmet({
      // helmet's default CSP blocks every cross-origin fetch. The demo page also signs in
      // against the auth service, so allow that one origin (WebSockets to 'self' are allowed).
      contentSecurityPolicy: {
        directives: {
          "connect-src": ["'self'", new URL(publicAuthUrl()).origin],
        },
      },
    }),
  );
  app.use(cors({ origin: corsOrigins() }));
  app.use(express.json());

  app.use("/health", healthRouter);
  // What the demo page needs to know about its environment.
  app.get("/client-config", (_req, res) => {
    res.json({
      framework: "Express",
      authUrl: publicAuthUrl(),
      peerDemoUrl: process.env.PEER_DEMO_URL ?? null,
    });
  });
  app.use("/rooms", roomsRouter);
  app.use(express.static(publicDir));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
