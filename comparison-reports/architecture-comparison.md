# Architecture comparison

How Express and NestJS shaped the same four projects. Fill in as each project lands.

Both e-commerce builds return identical responses (the same Postman collection passes against each, 147 assertions), so the differences below come from the frameworks, not from the features.

| Topic | Express | NestJS |
|---|---|---|
| Project structure | Grouped by layer: `routes/` (one router per resource), `middleware/`, `lib/`. Flat and small. You choose the layout, and nothing enforces it | Grouped by feature: each resource has its own folder with module, controller, service, entity and schemas. The CLI and `@Module` boundaries enforce it |
| Routing / controllers | `Router()` per resource, mounted in `app.ts`. Each handler parses its input, queries the database and sends the response | `@Controller` classes with `@Get`/`@Post` decorators. Controllers stay thin (about 50 to 60 lines) and pass work to an `@Injectable` service |
| Dependency injection | None. Modules import singletons directly (`prisma` from `lib/db.ts`) | Built in. Services receive `Repository<T>`, `DataSource` and `JwtService` through the constructor. Modules must `import`/`export` providers, for example `AuthModule` exports the guards and `JwtModule` |
| Validation | Zod schemas called by hand in each handler: `schema.parse(req.body)` | The same Zod schemas, passed as `@Body({ schema })` / `@Query({ schema })`. One global `StandardSchemaValidationPipe` runs them, and handlers get typed values |
| Error handling | `AppError` class plus one error middleware that maps `ZodError`, `AppError` and Prisma codes (`P2002`, `P2025`) to `{ error: { code, message } }`. Express 5 forwards async errors on its own | `AppException extends HttpException`, plus one global `@Catch()` filter that maps the same cases. It reads raw Postgres codes (`23505`, `23503`) from TypeORM's `QueryFailedError` |
| Data access (Prisma vs TypeORM) | Schema-first: `schema.prisma` produces the migrations and a generated, fully typed client. Plain object queries (`findMany({ where, include })`). It skips `undefined` filters, so optional filters cost nothing | Code-first: decorated entity classes, with migrations generated from the entity diff. The repository API covers simple cases. Filtered lists and joins with partial selects need the query builder, because TypeORM 1.x throws on `undefined` in `where` |
| Auth (middleware vs guards) | `requireAuth` / `requireAdmin` middleware sets `req.user`, with a global type augmentation of `Express.Request`. Applied per route or with `router.use(requireAuth)` | `AuthGuard` / `AdminGuard` implement `CanActivate`, applied with `@UseGuards(...)`. A `@CurrentUser()` param decorator replaces `req.user!` |
| Real-time (Socket.IO vs gateway) | `new Server(httpServer)` next to Express on one port. `io.use` authenticates the handshake, and `socket.on(event, (payload, ack) => …)` handles events through a small `handle()` helper (validation + ack in the HTTP error shape). Presence is a module-level object | `@WebSocketGateway` sharing the HTTP port. Handshake auth is Socket.IO middleware registered in `afterInit`. `@SubscribeMessage` handlers return the ack. Presence is a singleton provider injected into the gateway and the rooms service |
| Microservices | _Week 4_ | _Week 4_ |
| Testing setup | Vitest + supertest on `createApp()`, with no server and no database for the smoke tests. Full suite deferred, Postman covers behaviour | Vitest unit specs plus an e2e config. The e2e test boots `AppModule`, so CI needs a Postgres service. Full suite deferred |
| Lines of code per project | **E-commerce:** 773 (`src` + `schema.prisma`, without seed and generated client)<br>**Auth:** 887<br>**Chat:** 537 | **E-commerce:** 1,285 (`src`, without seed, migrations, spec and Observe), about 1.7× Express<br>**Auth:** 1,251, about 1.4× Express<br>**Chat:** 781, about 1.45× Express |

## Notes per project

### E-commerce API

**What was the same.** The endpoints, the Zod schemas (copied over unchanged), the error shape, the JWT payload check, and the checkout logic. Checkout runs in one transaction, sorts cart lines by product id so two checkouts lock rows in the same order, and takes stock with a single conditional `UPDATE ... WHERE stock >= qty`. Cancelling an order uses the same conditional-update trick on `status = PENDING`. The race tests gave the same result in both: 12 buyers for 8 units gave 8 orders, and 5 concurrent cancels gave one success.

**Where Express was easier**
- Less code and fewer files. A feature is one router file, and you can read a request from top to bottom in one place.
- Prisma's query objects made optional filters trivial. `include`/`select` gave the exact response shape with no extra work.
- The migration-on-start pattern (`prisma migrate deploy && node dist/server.js`) was a single `CMD` line.

**Where NestJS was easier**
- Validation and auth are declared, not called. A route's decorators show what it accepts and who may call it, and a handler can't forget to parse its input.
- Business logic lives in services that don't know about HTTP. That will matter in week 4, when the same logic has to sit behind a message transport.
- TypeORM entities can declare a `CHECK` constraint (`stock >= 0`), and the migration picks it up. In Prisma it had to be a hand-written SQL migration.

**What bit us**
- *Express:* `req.user` needed a `declare global` augmentation and a `!` in every handler. `z.coerce.boolean()` turns `"false"` into `true`, so the query used `z.stringbool()`. Prisma 7 needs a driver adapter (`@prisma/adapter-pg`), and `npm i prisma` with no version installs the 8.0 RC.
- *NestJS:* module wiring errors (a guard that needs `JwtService` in a module that doesn't import `AuthModule`) only appear at startup. TypeORM 1.x throws on `undefined` `where` values, which pushed the product list onto the query builder. ESM entity files that import each other need `Relation<>` to avoid "Cannot access X before initialization". `JwtModule.registerAsync` was needed so the secret is read after `.env` loads.

**Known parity gaps** (small, both still pass Postman)
- Malformed JSON: Express returns `INVALID_JSON`, Nest returns `BAD_REQUEST`.
- A bad `:id`: the validation details path is `["id"]` in Express and `[]` in Nest.

**Verdict for this project.** For a small CRUD API, Express + Prisma gets there faster with about 40% less code. NestJS's extra code is mostly structure (modules, DI, decorators). It pays off when the codebase grows or more people work on it, not at this size.

### Auth system

**What was the same.** The endpoints, the Zod schemas, the error codes, and every security decision:
- argon2id with a dummy hash so failed logins take equal time
- 15-minute access tokens
- refresh tokens hashed with SHA-256, in families, rotated in a transaction with a conditional update, with reuse revoking the family outside the transaction
- typed, single-use email tokens
- a password reset that revokes every session
- a login limiter that counts attempts before hashing

Both builds pass the same 178 Postman assertions. Five parallel refreshes with one token gave 1 success and 4 rejections, and 20 parallel wrong logins gave 5 × 401 and 15 × 429 in both.

**Where Express was easier**
- Plain modules with functions. The limiter is a `Map` and a timer at module level, and the transaction helpers take `db = prisma` as a default parameter.
- Prisma's client-level `omit` hides `passwordHash` everywhere without extra work. `updateMany` returns `count`, and `findUniqueOrThrow` turns into a 404 through the error handler's P2025 mapping.
- Setting a response header before throwing (`res.set('Retry-After', …)`) is one line in the handler.

**Where NestJS was easier**
- Reuse across features. `AdminModule` imports `AuthModule` and gets the guards and `RefreshTokensService` injected, instead of importing files across folders.
- `@UseGuards(AuthGuard, AdminGuard)` on the class protects a whole controller. `@Ip()` and `@Query({ schema })` declare inputs the same way as `@Body`.
- Lifecycle hooks: `onModuleDestroy` stops the limiter's timer when the app closes, which keeps e2e tests clean.
- Migrations generated from entity changes (`RefreshTokens`, `EmailTokens`), with the indexes and the `ON DELETE CASCADE` foreign keys included.

**What bit us**
- *Express:* Prisma 7's `migrate dev` doesn't run `generate`. The `omit` client option made `Prisma.TransactionClient` unusable as a parameter type. An id above the INT maximum came back as a 500 until `idParams` was capped.
- *NestJS:* a provider that was imported but not listed in `providers` fails at boot, not at compile time. `findOneByOrFail` throws `EntityNotFoundError` (a 500 through our filter). oxlint flagged spreading an entity instance (`no-misused-spread`).

**Known parity gaps:** none new. The week 1 gaps (malformed JSON, the details path for a bad `:id`) still apply.

**Deployment note:** the live apps sit behind Cloudflare and then Coolify's Caddy proxy. Caddy has no `trusted_proxies` configured, so it replaces `X-Forwarded-For` with the Cloudflare edge address. With `TRUST_PROXY=1`, the limiter's per-IP counters are therefore per Cloudflare edge, not per client. Fixing it means setting `trusted_proxies` for Cloudflare's ranges in the shared Caddy config, or reading `CF-Connecting-IP`.

**Verdict for this project.** The gap narrowed. Auth has more real logic per endpoint than CRUD, so Nest's structure is a smaller share of the code (1.4× instead of 1.7×), and its module exports paid off once a second feature (admin) needed the first one's services. Express was still faster to write and easier to debug, and performance was the same.

### Real-time chat

**What was the same.** The protocol (event names, payloads, the ack shape and the error codes), the HTTP routes, the in-memory presence logic (word for word, as a class in Express and a provider in Nest), the schema (rooms, and messages with an index on `roomId, id`), and the auth model:
- the chat apps have no users of their own
- they verify the week 2 access tokens with the auth service's `JWT_SECRET`
- they fetch display names once per connection from `AUTH_URL/auth/me`

One smoke client (`tools/chat-smoke`, 36 checks with real sockets) and one Postman collection (43 assertions) pass against both, locally and live.

**Where Express was easier**
- Wiring: one HTTP server, `attachSocketServer(server)`, done. The handshake middleware, the handlers and the disconnect logic sit in one file you read top to bottom.
- Acks are plain callbacks, so making them identical to the HTTP error shape was a ten-line helper.

**Where NestJS was easier**
- The gateway class lists every event as a decorated method, which makes the protocol easy to see.
- Sharing state: `PresenceService` is injected into both the gateway and the REST `RoomsService` (for `online` counts), with no module-level singleton to import.
- The REST side reused the week 2 pieces (guards, `@CurrentUser`, `AppException`, the filter) with no changes.

**What bit us**
- *Both:* production deploys run migrations but not seeds, so the live `general` and `random` rooms had to be created through `POST /rooms`.
- *NestJS:* gateway errors have their own path (`WsException`, WebSocket exception filters) with a different shape, so the handlers wrap their work in an `ack()` helper to stay identical to Express. Handshake auth has to be Socket.IO middleware in `afterInit`: guards on `@SubscribeMessage` would only run per event, after the connection was already accepted.

**Known parity gaps:** none found. The week 1 gaps (malformed JSON, the details path for a bad `:id`) still apply to the HTTP side.

**Scaling note:** presence and broadcasts are per process. A second instance would need the Socket.IO Redis adapter for broadcasts, and a shared store for presence. This is the same limit as week 2's login limiter.

**Verdict for this project.** A tie, with a different flavour in each. Express plus Socket.IO is the most direct way to build this, and it was 15% faster under fan-out load. Nest's gateway gives the protocol a clear home and makes shared state easy to inject, but matching Express's error contract took custom code. For a small team, either is fine. As the protocol grows, Nest's structure helps more.

### SaaS platform + microservices
