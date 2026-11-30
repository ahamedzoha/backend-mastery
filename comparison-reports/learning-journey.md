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

## Week 3 · 2 to 8 Nov · real-time chat

## Week 4 · 9 to 15 Nov · SaaS + microservices

## When I would pick each framework
