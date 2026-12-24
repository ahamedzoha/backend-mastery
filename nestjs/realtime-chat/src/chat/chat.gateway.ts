import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { z, ZodError } from 'zod';
import { ProfilesService } from '../auth/profiles.service.js';
import { TokensService } from '../auth/tokens.service.js';
import { AppException } from '../common/app.exception.js';
import { corsOrigins, isSocketOriginAllowed } from '../common/cors-origins.js';
import { RateWindows } from '../common/rate-windows.js';
import { type ChatUser, PresenceService } from './presence.service.js';
import { RoomsService } from './rooms.service.js';

// The same protocol as the Express app:
//   client -> server (each with an ack callback): room:join, room:leave, message:send
//   server -> client: message:new, user:joined, user:left
// Every ack is { ok: true, ... } or { ok: false, error: { code, message } }, the HTTP error shape.
// A handler's return value is what Nest sends back as the ack.

const HISTORY_ON_JOIN = 50;
// Per user, not per socket: opening more tabs or reconnecting doesn't buy more messages.
const MAX_MESSAGES = 20;

const roomRef = z.object({ roomId: z.number().int().positive() });
const sendBody = roomRef.extend({ text: z.string().trim().min(1).max(2000) });

type SocketData = { user: ChatUser; exp: number };
type ChatSocket = Socket<any, any, any, SocketData>;

const channel = (roomId: number) => `room:${roomId}`;

// No port: the gateway shares the HTTP server (and port) with the REST routes.
@WebSocketGateway({
  cors: { origin: corsOrigins() },
  allowRequest: (req, callback) => callback(null, isSocketOriginAllowed(req)),
})
export class ChatGateway implements OnGatewayInit, OnGatewayDisconnect {
  @WebSocketServer() private readonly server: Server;
  private readonly logger = new Logger('Chat');
  private readonly sent = new RateWindows(10_000);

  constructor(
    private readonly tokens: TokensService,
    private readonly profiles: ProfilesService,
    private readonly rooms: RoomsService,
    private readonly presence: PresenceService,
  ) {}

  // Socket.IO middleware, the same as Express's io.use: runs once per connection, before any
  // event. A rejected handshake reaches the client as connect_error with data.code.
  afterInit(server: Server) {
    server.use((socket: ChatSocket, next) => {
      this.authenticate(socket).then(
        () => next(),
        (err: unknown) => {
          const { code, message } = this.toAckError(err) as {
            code: string;
            message: string;
          };
          next(Object.assign(new Error(message), { data: { code } }));
        },
      );
    });
  }

  @SubscribeMessage('room:join')
  join(@ConnectedSocket() socket: ChatSocket, @MessageBody() payload: unknown) {
    return this.ack(async () => {
      const { roomId } = roomRef.parse(payload ?? {});
      this.assertTokenFresh(socket);
      const room = await this.rooms.get(roomId);
      const { user } = socket.data;
      await socket.join(channel(roomId));
      // Announce only the user's first tab, so a second tab doesn't say "joined" twice.
      if (this.presence.join(roomId, user, socket.id)) {
        socket.to(channel(roomId)).emit('user:joined', { roomId, user });
      }
      const messages = await this.rooms.recentMessages(roomId, HISTORY_ON_JOIN);
      return { room, members: this.presence.members(roomId), messages };
    });
  }

  @SubscribeMessage('room:leave')
  leave(
    @ConnectedSocket() socket: ChatSocket,
    @MessageBody() payload: unknown,
  ) {
    return this.ack(async () => {
      const { roomId } = roomRef.parse(payload ?? {});
      this.assertInRoom(roomId, socket);
      await socket.leave(channel(roomId));
      if (this.presence.leave(roomId, socket.data.user.id, socket.id)) {
        this.server
          .to(channel(roomId))
          .emit('user:left', { roomId, user: socket.data.user });
      }
      return {};
    });
  }

  @SubscribeMessage('message:send')
  send(@ConnectedSocket() socket: ChatSocket, @MessageBody() payload: unknown) {
    return this.ack(async () => {
      const { roomId, text } = sendBody.parse(payload ?? {});
      this.assertTokenFresh(socket);
      this.assertInRoom(roomId, socket);
      const { user } = socket.data;
      const key = String(user.id);
      const wait = this.sent.waitFor(key, MAX_MESSAGES);
      if (wait > 0) {
        throw new AppException(
          429,
          'TOO_MANY_REQUESTS',
          `You're sending messages too fast. Try again in ${wait}s`,
        );
      }
      this.sent.add(key);
      const message = await this.rooms.saveMessage(
        roomId,
        user.id,
        user.name,
        text,
      );
      // To everyone in the room, the sender included: all clients render from the same event.
      this.server.to(channel(roomId)).emit('message:new', message);
      return { message };
    });
  }

  handleDisconnect(socket: ChatSocket) {
    // A socket rejected by the handshake middleware never got a user.
    const user = socket.data?.user;
    if (!user) return;
    for (const roomId of this.presence.leaveAll(user.id, socket.id)) {
      this.server.to(channel(roomId)).emit('user:left', { roomId, user });
    }
  }

  private async authenticate(socket: ChatSocket) {
    const token: unknown = socket.handshake.auth?.token;
    if (typeof token !== 'string') {
      throw new AppException(401, 'UNAUTHENTICATED', 'Missing token');
    }
    const { id, exp } = await this.tokens.verify(token);
    const { name } = await this.profiles.fetch(token);
    socket.data = { user: { id, name }, exp };
  }

  /**
   * The token was checked at connect, but a socket can stay open long after the 15-minute token
   * expires. The client reconnects with a fresh token from /auth/refresh.
   */
  private assertTokenFresh(socket: ChatSocket) {
    if (Date.now() / 1000 >= socket.data.exp) {
      throw new AppException(
        401,
        'TOKEN_EXPIRED',
        'Reconnect with a fresh token',
      );
    }
  }

  private assertInRoom(roomId: number, socket: ChatSocket) {
    if (!this.presence.isIn(roomId, socket.id)) {
      throw new AppException(409, 'NOT_IN_ROOM', 'Join the room first');
    }
  }

  /** Runs a handler and turns any error into { ok: false, error }, like the HTTP filter does. */
  private async ack(handler: () => Promise<object>) {
    try {
      return { ok: true, ...(await handler()) };
    } catch (err) {
      return { ok: false, error: this.toAckError(err) };
    }
  }

  private toAckError(err: unknown) {
    if (err instanceof ZodError) {
      return { code: 'VALIDATION', details: err.issues };
    }
    if (err instanceof AppException) {
      return { code: err.code, message: err.message };
    }
    this.logger.error(err);
    return { code: 'INTERNAL', message: 'Something went wrong' };
  }
}
