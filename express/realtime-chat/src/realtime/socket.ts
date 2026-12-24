import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { z, ZodError } from "zod";
import { verifyToken } from "../lib/auth.js";
import { corsOrigins, isSocketOriginAllowed } from "../lib/cors-origins.js";
import { prisma } from "../lib/db.js";
import { AppError } from "../lib/errors.js";
import { recentMessages } from "../lib/history.js";
import { fetchProfile } from "../lib/profiles.js";
import { RateWindows } from "../lib/rate-windows.js";
import { type ChatUser, presence } from "./presence.js";

// Event names and payloads are the protocol both frameworks implement:
//   client -> server (each with an ack callback): room:join, room:leave, message:send
//   server -> client: message:new, user:joined, user:left
// Every ack is { ok: true, ... } or { ok: false, error: { code, message } }, the HTTP error shape.

const HISTORY_ON_JOIN = 50;

// Per user, not per socket: opening more tabs or reconnecting doesn't buy more messages.
const MAX_MESSAGES = 20;
const sent = new RateWindows(10_000);

const roomRef = z.object({ roomId: z.number().int().positive() });
const sendBody = roomRef.extend({ text: z.string().trim().min(1).max(2000) });

type SocketData = { user: ChatUser; exp: number };
type ChatSocket = Socket<any, any, any, SocketData>;

const channel = (roomId: number) => `room:${roomId}`;

function toAckError(err: unknown) {
  if (err instanceof ZodError)
    return { code: "VALIDATION", details: err.issues };
  if (err instanceof AppError) return { code: err.code, message: err.message };
  console.error(err);
  return { code: "INTERNAL", message: "Something went wrong" };
}

/**
 * The token was checked at connect, but a socket can stay open long after the 15-minute token
 * expires. The client reconnects with a fresh token from /auth/refresh.
 */
function assertTokenFresh(socket: ChatSocket) {
  if (Date.now() / 1000 >= socket.data.exp) {
    throw new AppError(401, "TOKEN_EXPIRED", "Reconnect with a fresh token");
  }
}

/** Registers a handler that validates its payload and always answers through the ack. */
function handle<S extends z.ZodType>(
  socket: ChatSocket,
  event: string,
  schema: S,
  handler: (input: z.infer<S>) => Promise<object>,
) {
  socket.on(event, async (payload: unknown, ack?: unknown) => {
    const reply = typeof ack === "function" ? ack : () => {};
    try {
      reply({ ok: true, ...(await handler(schema.parse(payload ?? {}))) });
    } catch (err) {
      reply({ ok: false, error: toAckError(err) });
    }
  });
}

export function attachSocketServer(httpServer: HttpServer) {
  const io = new Server(httpServer, {
    cors: { origin: corsOrigins() },
    allowRequest: (req, callback) => callback(null, isSocketOriginAllowed(req)),
  });

  // Runs once per connection, before "connection". The client sends its access token in
  // io(url, { auth: { token } }). A rejected handshake reaches the client as connect_error.
  io.use(async (socket: ChatSocket, next) => {
    try {
      const token: unknown = socket.handshake.auth?.token;
      if (typeof token !== "string") {
        throw new AppError(401, "UNAUTHENTICATED", "Missing token");
      }
      const { id, exp } = await verifyToken(token);
      const { name } = await fetchProfile(token);
      socket.data = { user: { id, name }, exp };
      next();
    } catch (err) {
      const { code, message } = toAckError(err) as {
        code: string;
        message: string;
      };
      next(Object.assign(new Error(message), { data: { code } }));
    }
  });

  io.on("connection", (socket: ChatSocket) => {
    const { user } = socket.data;

    handle(socket, "room:join", roomRef, async ({ roomId }) => {
      assertTokenFresh(socket);
      const room = await prisma.room.findUnique({ where: { id: roomId } });
      if (!room) throw new AppError(404, "ROOM_NOT_FOUND", "Room not found");
      await socket.join(channel(roomId));
      // Announce only the user's first tab, so a second tab doesn't say "joined" twice.
      if (presence.join(roomId, user, socket.id)) {
        socket.to(channel(roomId)).emit("user:joined", { roomId, user });
      }
      const messages = await recentMessages(roomId, HISTORY_ON_JOIN);
      return { room, members: presence.members(roomId), messages };
    });

    handle(socket, "room:leave", roomRef, async ({ roomId }) => {
      if (!presence.isIn(roomId, socket.id)) {
        throw new AppError(409, "NOT_IN_ROOM", "Join the room first");
      }
      await socket.leave(channel(roomId));
      if (presence.leave(roomId, user.id, socket.id)) {
        io.to(channel(roomId)).emit("user:left", { roomId, user });
      }
      return {};
    });

    handle(socket, "message:send", sendBody, async ({ roomId, text }) => {
      assertTokenFresh(socket);
      if (!presence.isIn(roomId, socket.id)) {
        throw new AppError(409, "NOT_IN_ROOM", "Join the room first");
      }
      const key = String(user.id);
      const wait = sent.waitFor(key, MAX_MESSAGES);
      if (wait > 0) {
        throw new AppError(
          429,
          "TOO_MANY_REQUESTS",
          `You're sending messages too fast. Try again in ${wait}s`,
        );
      }
      sent.add(key);
      const message = await prisma.message.create({
        data: { roomId, userId: user.id, userName: user.name, text },
      });
      // To everyone in the room, the sender included: all clients render from the same event.
      io.to(channel(roomId)).emit("message:new", message);
      return { message };
    });

    socket.on("disconnect", () => {
      for (const roomId of presence.leaveAll(user.id, socket.id)) {
        io.to(channel(roomId)).emit("user:left", { roomId, user });
      }
    });
  });

  return io;
}
