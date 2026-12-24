# Express · Real-time chat

> **Week 3** (planned 2 to 8 Nov, built 15 Dec) · Express 5, Socket.IO 4.8, Prisma 7, Zod · port `3003` · database `express_chat`

Live at **https://express-chat.azazahamed.com** (tokens from https://express-auth.azazahamed.com).

**Demo page:** open the app's root URL in a browser. You can create an account or sign in (against the auth service), pick a room and chat. Open a second window (each tab keeps its own session) with another account to see messages, join/leave notices and presence arrive live. The **Socket events** panel shows every event and ack as it happens. It's plain HTML, CSS and JS in `public/`, with no build step, and the NestJS app serves an identical copy.

Chat rooms with real-time messages, join and leave notifications, presence and message history. There are no users here: the week 2 auth service ([`express/auth-system`](../auth-system)) issues the tokens, and chat verifies them with the public key that service publishes, so chat holds no secret. The NestJS version in [`nestjs/realtime-chat`](../../nestjs/realtime-chat) speaks the same protocol, and the same smoke client passes against both.

## Run it

```bash
docker compose up -d                    # from the repo root: Postgres
# Start the week 2 auth service first (express/auth-system on :3002).
cp .env.example .env
npm install
npm run db:migrate && npm run db:generate
npm run db:seed                         # rooms: general, random
npm run dev                             # http://localhost:3003/health

# from the repo root: the Socket.IO behaviour check (36 checks)
cd tools/chat-smoke && npm install && npm run express
```

| Variable | What it's for |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `CORS_ORIGINS` | Optional: other sites whose pages may call the API or open a socket, comma-separated |
| `AUTH_URL` | The auth service. Chat verifies tokens with the public key from its `/.well-known/jwks.json`, and reads each user's display name from its `/auth/me` once per connection |
| `PUBLIC_AUTH_URL` | Optional: the auth service as the browser sees it, if different from `AUTH_URL` |
| `PEER_DEMO_URL` | Optional: the demo page links to the same chat on the other framework |

## Protocol

Connect with Socket.IO and the access token from the auth service:

```js
const socket = io('http://localhost:3003', { auth: { token: accessToken } });
socket.on('connect_error', (err) => console.log(err.data.code)); // UNAUTHENTICATED, INVALID_TOKEN, AUTH_UNAVAILABLE
const res = await socket.emitWithAck('room:join', { roomId: 1 });
// res = { ok: true, room, members: [{ id, name }], messages: [...last 50] }
```

| Client sends (with an ack) | The ack | The server sends to the room |
|---|---|---|
| `room:join { roomId }` | `room`, online `members`, the last 50 `messages` (oldest first) | `user:joined { roomId, user }` to the others, on the user's first tab only |
| `room:leave { roomId }` | `{}` | `user:left { roomId, user }`, when the user's last tab leaves |
| `message:send { roomId, text }` | the saved `message` | `message:new` to everyone in the room, the sender included |
| (disconnect) | | `user:left` for every room the user fully left |

Every ack is `{ ok: true, ... }` or `{ ok: false, error: { code, message } }`, the same shape as HTTP errors. Codes: `VALIDATION`, `ROOM_NOT_FOUND`, `NOT_IN_ROOM`, `TOO_MANY_REQUESTS`, `TOKEN_EXPIRED` (on join or send: the socket outlived its 15-minute token: reconnect with a fresh one from `/auth/refresh`).

A message is `{ id, roomId, userId, userName, text, createdAt }`. Text is trimmed, 1 to 2,000 characters.

## HTTP

| Method | Path | Who | What |
|---|---|---|---|
| GET | `/` | public | The demo page (`public/`) |
| GET | `/health` | public | `{ "status": "ok" }` |
| GET | `/client-config` | public | What the demo page needs: `{ framework, authUrl, peerDemoUrl }` |
| GET | `/rooms` | logged in | Rooms with `online`: users connected right now (tabs are counted once) |
| POST | `/rooms` | logged in | `{ name }`, lowercased, letters, digits and dashes. 409 if taken |
| GET | `/rooms/:id/messages?before=&limit=` | logged in | Older history: `{ data, hasMore }`, oldest first. Pass the oldest id you have as `before` |
| DELETE | `/rooms/:id` | admin | Deletes the room and its messages |

Postman: [`postman/realtime-chat.postman_collection.json`](../../postman) covers the HTTP side. The Socket.IO side is in [`tools/chat-smoke`](../../tools/chat-smoke), because newman can't drive Socket.IO.

## How it works

- **One server, two protocols.** `server.ts` creates one HTTP server. Express handles the routes, and Socket.IO handles `/socket.io/` on the same port (`src/realtime/socket.ts`).
- **Auth at the handshake.** An `io.use` middleware verifies the token and fetches the display name before the `connection` event, so every handler can rely on `socket.data.user`.
- **Limits.** 20 messages per user every 10 seconds, across all their tabs, then `TOO_MANY_REQUESTS`.
- **Presence** (`src/realtime/presence.ts`) is in memory: room → user → that user's sockets. That's how a second tab doesn't announce a second join, and why `online` counts users. It only covers one process. With several instances, presence and broadcasts need the Socket.IO Redis adapter.
- **Messages are saved first, then broadcast**, so history and the live stream always agree. The display name is copied onto the message, so history needs no call to the auth service.
- **History** reads "the newest N of a room" with the `(roomId, id)` index, then reverses it. Paging uses ids, not offsets, so new messages don't shift the pages.

## Structure

```text
src/
├── server.ts              one HTTP server: Express + Socket.IO
├── app.ts                 Express app (health, rooms)
├── realtime/socket.ts     handshake auth, room:join/leave, message:send, disconnect
├── realtime/presence.ts   who is online in which room
├── routes/rooms.ts        GET/POST /rooms, history, DELETE (admin)
├── lib/auth.ts            verify the auth service's tokens
├── lib/profiles.ts        GET AUTH_URL/auth/me for display names
├── lib/history.ts         newest N messages, oldest first
└── lib/db.ts, errors.ts, validation.ts, middleware/
prisma/schema.prisma       Room, Message
public/                    demo page (index.html, app.js, styles.css), identical in the NestJS app
test/                      HTTP smoke tests + presence unit tests
```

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
- [ ] Tests pass in CI (unit and smoke tests pass; the full suite is deferred, and `tools/chat-smoke` covers behaviour)
- [x] Deployed, URL added to the root README
- [x] Week 3 report written in `comparison-reports/learning-journey.md`
