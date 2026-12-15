import cors from "cors";
import express from "express";
import helmet from "helmet";
import { errorHandler, notFound } from "./middleware/errors.js";
import { healthRouter } from "./routes/health.js";
import { roomsRouter } from "./routes/rooms.js";

// The HTTP side: health, rooms and message history. Socket.IO attaches to the same
// HTTP server in server.ts and handles its own /socket.io/ path before Express sees it.
export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json());

  app.use("/health", healthRouter);
  app.use("/rooms", roomsRouter);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
