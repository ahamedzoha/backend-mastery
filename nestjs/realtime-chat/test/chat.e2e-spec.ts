import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { AddressInfo } from 'node:net';
import { io as connectClient, type Socket } from 'socket.io-client';
import { DataSource } from 'typeorm';
import { ProfilesService } from '../src/auth/profiles.service.js';
import { Room } from '../src/chat/room.entity.js';
import { createTestApp } from './create-app.js';

// No auth service in tests: the display name lookup returns a fixed profile.
const fakeProfiles = {
  fetch: async () => ({ id: 0, name: 'Tester' }),
};

// Real Socket.IO gateway on a random port, real client, real database.
let app: INestApplication;
let jwt: JwtService;
let url: string;
let roomId: number;
const sockets: Socket[] = [];

beforeAll(async () => {
  app = await createTestApp((b) =>
    b.overrideProvider(ProfilesService).useValue(fakeProfiles),
  );
  await app.listen(0);
  url = `http://localhost:${(app.getHttpServer().address() as AddressInfo).port}`;
  jwt = app.get(JwtService, { strict: false });
  roomId = (
    await app
      .get(DataSource)
      .getRepository(Room)
      .save({ name: `room-${Date.now()}` })
  ).id;
});

afterAll(async () => {
  for (const socket of sockets) socket.close();
  await app.close();
});

/** An access token like the auth service issues, signed with the shared secret. */
const token = (userId: number, expiresInSeconds = 900) =>
  jwt.sign(
    { sub: String(userId), role: 'CUSTOMER' },
    { expiresIn: expiresInSeconds },
  );

function connect(authToken?: string) {
  return new Promise<Socket>((resolve, reject) => {
    const socket = connectClient(url, {
      auth: authToken ? { token: authToken } : {},
      transports: ['websocket'],
      reconnection: false,
    });
    sockets.push(socket);
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

describe('chat acks', () => {
  it('rejects a handshake with a bad token', async () => {
    await expect(connect('not-a-token')).rejects.toMatchObject({
      data: { code: 'INVALID_TOKEN' },
    });
  });

  it("refuses a message to a room the socket hasn't joined", async () => {
    const socket = await connect(token(1));
    const ack = await socket.emitWithAck('message:send', {
      roomId,
      text: 'hi',
    });
    expect(ack).toEqual({
      ok: false,
      error: { code: 'NOT_IN_ROOM', message: expect.any(String) },
    });
  });

  it('refuses a message once the socket has outlived its token', async () => {
    // Valid when the socket connects, expired 2 seconds later.
    const socket = await connect(token(2, 2));
    expect((await socket.emitWithAck('room:join', { roomId })).ok).toBe(true);
    expect(
      (await socket.emitWithAck('message:send', { roomId, text: 'before' })).ok,
    ).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 2100));
    const ack = await socket.emitWithAck('message:send', {
      roomId,
      text: 'after',
    });
    expect(ack.error.code).toBe('TOKEN_EXPIRED');
    // Joining is refused too, or the socket could keep reading new rooms.
    const join = await socket.emitWithAck('room:join', { roomId });
    expect(join.error.code).toBe('TOKEN_EXPIRED');
  });

  it('answers bad input with VALIDATION in the ack', async () => {
    const socket = await connect(token(3));
    const ack = await socket.emitWithAck('room:join', { roomId: 'general' });
    expect(ack.ok).toBe(false);
    expect(ack.error.code).toBe('VALIDATION');
  });

  it('limits how fast one user can send, across all their tabs', async () => {
    const tabs = [await connect(token(4)), await connect(token(4))];
    for (const tab of tabs) await tab.emitWithAck('room:join', { roomId });
    const acks = await Promise.all(
      Array.from({ length: 24 }, (_, i) =>
        tabs[i % 2].emitWithAck('message:send', {
          roomId,
          text: `message ${i}`,
        }),
      ),
    );
    expect(acks.filter((ack) => ack.ok)).toHaveLength(20);
    const refused = acks.filter((ack) => !ack.ok);
    expect(refused.map((ack) => ack.error.code)).toEqual(
      Array(4).fill('TOO_MANY_REQUESTS'),
    );
  });
});
