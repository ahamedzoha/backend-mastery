# Learning journey

One entry per week, written every Sunday. Template from the original plan.

## Week 1 · 19 to 25 Oct · e-commerce API

Planned for one week, but it actually ran from 19 October to 18 November. Express was built first, then NestJS, then both were deployed to Coolify. The test suites are deferred, and both builds pass the same Postman collection (147 assertions).

**Express.js**

- Strengths: Simple to get started for small apps. Unopinionated and let's me design as I please. Fast. Each resource is one router file you can read from top to bottom. Express 5 forwards async errors on its own, so no `asyncHandler`. Prisma's object queries made optional filters and response shapes easy.
- Challenges: Having to do many things by hand due to minimal standardization. Every handler has to remember `schema.parse`. `req.user` needed a `declare global` augmentation and a `!` everywhere. Prisma 7 needs a driver adapter, and `npm i prisma` with no version installs the 8.0 RC. Prisma can't express a `CHECK` constraint, so `stock >= 0` was a hand-written SQL migration.
- Key learnings: preventing oversell with one conditional `UPDATE ... WHERE stock >= qty` inside a transaction, with cart lines sorted by product id so two checkouts can't deadlock. Query strings are always strings (`z.coerce`, and `z.stringbool()` because `z.coerce.boolean()` turns `"false"` into `true`). A container that runs `prisma migrate deploy` before the app keeps the old version serving if a migration fails.

**NestJS**

- Strengths: validation and auth are declared on the route (`@Body({ schema })`, `@UseGuards`), so a handler can't skip them. Services don't know about HTTP, and dependency injection makes the wiring explicit. TypeORM entities declare `CHECK` constraints, and migrations are generated from the entities.
- Challenges: module wiring errors only show up at startup (a guard that needs `JwtService` in a module that doesn't import `AuthModule`). TypeORM 1.x throws on `undefined` `where` values, which pushed the product list onto the query builder. ESM entities that import each other need `Relation<>`. `JwtModule.registerAsync` was needed so the secret is read after `.env` loads. Matching the exact Express response shapes took a global exception filter and partial `addSelect`.
- Key learnings: how modules, providers, guards, pipes and filters fit together, and which one to reach for. Standard Schema let the Express Zod schemas move over unchanged. `manager.decrement(..., { stock: MoreThanOrEqual(qty) })` gives the same oversell guard as Prisma's `updateMany`.

**Framework comparison** (details in [architecture-comparison.md](architecture-comparison.md) and [performance-benchmarks.md](performance-benchmarks.md))

- Development speed: Express was faster for a CRUD API this size. NestJS needed about 1.7× the code (1,285 lines vs 773), mostly modules, decorators and services.
- Code quality: NestJS enforces a consistent layout and keeps business logic separate from HTTP. With Express, the structure depends on discipline.
- Developer experience: Express is easier to debug, because there's less magic. NestJS gives clearer conventions, but its errors (DI, ESM entities, TypeORM quirks) are harder to read.
- Performance: Express is about 2× faster with no database work, and 30 to 45% faster on product lists. NestJS is slightly faster on single-product lookups. Login is limited by bcrypt to about 19/s in both. The Express image is 2.4× bigger (767 MB vs 325 MB) because the Prisma CLI ships in it.

**Next week focus:** the auth system in both frameworks. Core: JWT auth, password hashing, protected routes, admin/customer roles. If time: refresh tokens, password reset, email verification, Google OAuth. Try native `bcrypt` or argon2 instead of `bcryptjs`, so hashing doesn't block the event loop. Keep parity gaps (error codes, details paths) out from day one.

---

## Week 2 · 26 Oct to 1 Nov · auth system

Planned for one week, built from 30 November to 8 December: Express first (four PRs, 30 November to 1 December), then NestJS (four PRs, 1 to 8 December). The core list (JWT, hashing, protected routes, roles) was already there from week 1, so the week went into a real auth server: refresh-token rotation with reuse detection, logout everywhere, email verification and password reset through Mailpit, admin user management and login rate limiting. Google OAuth was the only "if time" item left out. Both builds pass the same Postman collection (80 requests, 178 assertions).

**Express.js**

- Strengths: the whole auth flow fits in a handful of plain modules (`lib/refresh-tokens.ts`, `lib/email-tokens.ts`, `lib/login-limiter.ts`), each readable on its own. Prisma's client-level `omit: { passwordHash: true }` keeps the hash out of every query by default. `updateMany` returning `count` makes "use this token only if it's still valid" a single conditional update. The limiter is a module with a `Map`, and nothing has to be registered anywhere.
- Challenges: Prisma 7's `migrate dev` no longer runs `generate`, so the first seed failed until `db:generate` ran. The `omit` client option broke `Prisma.TransactionClient` as a parameter type, so the helpers take `Pick<typeof prisma, 'refreshToken'>`. argon2's options needed `as const`. An id above 2,147,483,647 got past Zod and came back as a 500 from Postgres, now capped in `idParams`.
- Key learnings: refresh-token rotation with token families, and why a reused token revokes the whole family *outside* the transaction (throwing inside it would roll the revoke back). Random tokens can be stored as a fast SHA-256 hash, and passwords need a slow hash. `forgot-password` must answer 204 for every email and send in the background, or its timing gives accounts away. Count login attempts *before* argon2, or a parallel burst gets past the limit while the hashes run. `trust proxy` decides what `req.ip` means behind a reverse proxy.

**NestJS**

- Strengths: `RefreshTokensService` is written once and reused by `AdminModule` through a module export. `@UseGuards(AuthGuard, AdminGuard)` on the controller class protects every admin route. Letting `AppException` carry response headers meant the limiter throws a 429 with `Retry-After` and no controller touches `res`. `OnModuleDestroy` clears the limiter's timer when the app closes. The migrations were generated from the entities, and the image runs them on start with the `typeorm` CLI it already ships.
- Challenges: DI wiring errors only show up when the app boots. A `LoginLimiter` that was imported but not listed in `providers` failed the e2e test, and module files misnamed `*.modules.ts` broke the e2e import. TypeORM's `findOneByOrFail` throws `EntityNotFoundError`, which the filter turns into a 500, so a missing user needs `findOneBy` and an explicit 404. oxlint's `no-misused-spread` caught `{ ...user }` on an entity instance (fixed with `Object.assign`). The `.env.example` copied from Express pointed `PUBLIC_URL` at the Express port.
- Key learnings: `dataSource.transaction` with an optional `EntityManager` parameter is the TypeORM version of Prisma's `tx` pattern, and `manager.update(...).affected` replaces `updateMany(...).count`. `@Query({ schema })`, `@Ip()` and class-level guards cover what Express did with `parse` calls and `router.use`.

**Framework comparison** (details in [architecture-comparison.md](architecture-comparison.md#auth-system) and [performance-benchmarks.md](performance-benchmarks.md#auth-system-week-2))

- Development speed: Express took about two days and NestJS about a week of calendar time. That isn't a fair contest, because the Nest track ported finished logic. The extra Nest time went into wiring (modules, providers, exports) and TypeORM differences, not into auth logic.
- Code size: 887 lines in Express against 1,251 in NestJS (1.4×, down from 1.7× in week 1). With more real logic per endpoint, the structural overhead is a smaller share.
- Developer experience: the same split as week 1. Express bugs are in the code you wrote. Nest bugs were mostly configuration (a missing provider, a file name, an ORM method that throws the wrong kind of error), and they show up at boot or at runtime, not at compile time.
- Performance: the same in practice. Switching from bcryptjs to argon2 took login from about 19/s to about 280/s in both, which is 14× more. `/auth/me` (JWT verify plus a primary-key lookup) ran at 14.3k req/s in Express and 15.2k in NestJS. The images stay 773 MB against 328 MB.

**Next week focus:** real-time chat with Socket.IO in Express and gateways in NestJS. Reuse this week's access tokens to authenticate socket connections. Decide where shared state lives, because rooms and presence across instances (and this week's limiter) need Redis once there is more than one process.

## Week 3 · 2 to 8 Nov · real-time chat

## Week 4 · 9 to 15 Nov · SaaS + microservices

## When I would pick each framework
