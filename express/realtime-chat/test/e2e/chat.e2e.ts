import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import jwt from "jsonwebtoken";
import { io as connectClient, type Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// No auth service in tests: the display name lookup returns a fixed profile.
vi.mock("../../src/lib/profiles.js", () => ({
  fetchProfile: async (token: string) => ({
    id: Number(jwt.decode(token)!.sub),
    name: `User ${jwt.decode(token)!.sub}`,
  }),
}));

const { createApp } = await import("../../src/app.js");
const { prisma } = await import("../../src/lib/db.js");
const { attachSocketServer } = await import("../../src/realtime/socket.js");

// Real Socket.IO server on a random port, real client, real database.
const server = createServer(createApp());
const io = attachSocketServer(server);
let url: string;
let roomId: number;
const sockets: Socket[] = [];

/** An access token like the auth service issues, signed with the shared secret. */
const token = (userId: number, expiresInSeconds = 900) =>
  jwt.sign({ sub: String(userId), role: "CUSTOMER" }, process.env.JWT_SECRET!, {
    expiresIn: expiresInSeconds,
  });

function connect(authToken?: string) {
  return new Promise<Socket>((resolve, reject) => {
    const socket = connectClient(url, {
      auth: authToken ? { token: authToken } : {},
      transports: ["websocket"],
      reconnection: false,
    });
    sockets.push(socket);
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
}

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  url = `http://localhost:${(server.address() as AddressInfo).port}`;
  roomId = (await prisma.room.create({ data: { name: `room-${Date.now()}` } }))
    .id;
});

afterAll(async () => {
  for (const socket of sockets) socket.close();
  await io.close();
  await prisma.$disconnect();
});

describe("chat acks", () => {
  it("rejects a handshake with a bad token", async () => {
    await expect(connect("not-a-token")).rejects.toMatchObject({
      data: { code: "INVALID_TOKEN" },
    });
  });

  it("refuses a message to a room the socket hasn't joined", async () => {
    const socket = await connect(token(1));
    const ack = await socket.emitWithAck("message:send", {
      roomId,
      text: "hi",
    });
    expect(ack).toEqual({
      ok: false,
      error: { code: "NOT_IN_ROOM", message: expect.any(String) },
    });
  });

  it("refuses a message once the socket has outlived its token", async () => {
    // Valid when the socket connects, expired 2 seconds later.
    const socket = await connect(token(2, 2));
    expect((await socket.emitWithAck("room:join", { roomId })).ok).toBe(true);
    expect(
      (await socket.emitWithAck("message:send", { roomId, text: "before" })).ok,
    ).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 2100));
    const ack = await socket.emitWithAck("message:send", {
      roomId,
      text: "after",
    });
    expect(ack.error.code).toBe("TOKEN_EXPIRED");
    // Joining is refused too, or the socket could keep reading new rooms.
    const join = await socket.emitWithAck("room:join", { roomId });
    expect(join.error.code).toBe("TOKEN_EXPIRED");
  });

  it("answers bad input with VALIDATION in the ack", async () => {
    const socket = await connect(token(3));
    const ack = await socket.emitWithAck("room:join", { roomId: "general" });
    expect(ack.ok).toBe(false);
    expect(ack.error.code).toBe("VALIDATION");
  });

  it("limits how fast one user can send, across all their tabs", async () => {
    const tabs = [await connect(token(4)), await connect(token(4))];
    for (const tab of tabs) await tab.emitWithAck("room:join", { roomId });
    const acks = await Promise.all(
      Array.from({ length: 24 }, (_, i) =>
        tabs[i % 2].emitWithAck("message:send", {
          roomId,
          text: `message ${i}`,
        }),
      ),
    );
    expect(acks.filter((ack) => ack.ok)).toHaveLength(20);
    const refused = acks.filter((ack) => !ack.ok);
    expect(refused.map((ack) => ack.error.code)).toEqual(
      Array(4).fill("TOO_MANY_REQUESTS"),
    );
  });
});
