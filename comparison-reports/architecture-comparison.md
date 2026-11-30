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
| Real-time (Socket.IO vs gateway) | _Week 3_ | _Week 3_ |
| Microservices | _Week 4_ | _Week 4_ |
| Testing setup | Vitest + supertest on `createApp()`, with no server and no database for the smoke tests. Full suite deferred, Postman covers behaviour | Vitest unit specs plus an e2e config. The e2e test boots `AppModule`, so CI needs a Postgres service. Full suite deferred |
| Lines of code per project | **E-commerce:** 773 (`src` + `schema.prisma`, without seed and generated client) | **E-commerce:** 1,285 (`src`, without seed, migrations, spec and Observe), about 1.7× Express |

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

### Real-time chat

### SaaS platform + microservices
