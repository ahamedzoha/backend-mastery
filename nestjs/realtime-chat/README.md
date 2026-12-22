# NestJS · Real-time chat

> **Week 3** (planned 2 to 8 Nov, built 15 Dec) · NestJS 12, Socket.IO gateway (`@nestjs/websockets` 12.6), TypeORM, Standard Schema (Zod) · port `3103` · database `nest_chat`

Live at **https://nest-chat.azazahamed.com** (tokens from https://nest-auth.azazahamed.com).

**Demo page:** open the app's root URL in a browser (served with `useStaticAssets` from `public/`, an identical copy of the Express app's page). `GET /client-config` tells the page its framework, auth URL and the other framework's demo (`PEER_DEMO_URL`).

The same chat as [`express/realtime-chat`](../../express/realtime-chat): the same events, acks, error codes and HTTP routes. The protocol is documented in the [Express README](../../express/realtime-chat/README.md#protocol). Tokens come from the week 2 auth service ([`nestjs/auth-system`](../auth-system)), verified with the same `JWT_SECRET`.

## Run it

```bash
docker compose up -d                    # from the repo root: Postgres
# Start the week 2 auth service first (nestjs/auth-system on :3102), with the same JWT_SECRET.
cp .env.example .env
npm install
npm run migration:run
npm run db:seed                         # rooms: general, random
npm run start:dev                       # http://localhost:3103/health

# from the repo root: the Socket.IO behaviour check (36 checks)
cd tools/chat-smoke && npm install && npm run nest
```

The variables are the same as Express: `DATABASE_URL`, `JWT_SECRET` (the auth service's) and `AUTH_URL`.

## Structure

```text
src/
├── main.ts                     validation pipe, exception filter, CORS. Gateways use the IoAdapter by default
├── app.module.ts               TypeORM + ChatModule
├── auth/
│   ├── auth.module.ts          JwtModule (verify only), exports the services and guards
│   ├── tokens.service.ts       verify the auth service's tokens
│   ├── profiles.service.ts     GET AUTH_URL/auth/me for display names
│   └── auth.guards.ts          AuthGuard, AdminGuard (HTTP)
├── chat/
│   ├── chat.module.ts
│   ├── chat.gateway.ts         handshake middleware, room:join/leave, message:send, disconnect
│   ├── presence.service.ts     who is online in which room (a singleton)
│   ├── rooms.controller.ts     GET/POST /rooms, history, DELETE (admin)
│   ├── rooms.service.ts        rooms, history, saving messages
│   └── room.entity.ts, message.entity.ts
├── common/                     AppException, exception filter, validation
├── migrations/                 Init
└── seed.ts
public/                         demo page, identical to express/realtime-chat/public (check with diff -r)
```

## How it maps to Express

| Express | NestJS |
|---|---|
| `new Server(httpServer)` in `server.ts` | `@WebSocketGateway({ cors })` with no port: it shares the HTTP server |
| `io.use((socket, next) => …)` | `server.use(…)` inside `afterInit(server)` |
| `socket.on(event, (payload, ack) => ack(result))` | `@SubscribeMessage(event)`: the handler's **return value** is the ack |
| `io.to(room).emit(…)` | `@WebSocketServer() server` then `this.server.to(room).emit(…)` |
| `socket.on('disconnect')` | `handleDisconnect(socket)` (`OnGatewayDisconnect`) |
| module-level `presence` object | `PresenceService` provider: one instance, injected into the gateway and the rooms service |

Errors in handlers don't go through Nest's `WsException`. A small `ack()` wrapper returns `{ ok: false, error }` in the HTTP error shape instead, so both frameworks send identical acks.

## Core features

- [x] Multiple chat rooms
- [x] Real-time messaging
- [x] User join / leave notifications
- [x] User presence
- [x] Message history (last 50 on join, older pages over HTTP)

## If time

- [ ] File sharing

## Done when

- [x] Every core feature works
- [ ] Tests pass in CI (unit and e2e smoke tests pass; the full suite is deferred, and `tools/chat-smoke` covers behaviour)
- [x] Deployed, URL added to the root README
- [x] Week 3 report written in `comparison-reports/learning-journey.md`
