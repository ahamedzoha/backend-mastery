# NestJS · Authentication system

> **Week 2** (planned 26 Oct to 1 Nov, built 1 to 8 Dec) · NestJS 12 (ESM), TypeORM, Standard Schema (Zod), argon2, nodemailer · port `3102` · database `nest_auth`

Live at **https://nest-auth.azazahamed.com** (no SMTP there, so emails are only logged).

The same auth server as [`express/auth-system`](../../express/auth-system): the same endpoints, the same responses and error codes, and the same Postman collection (80 requests, 178 assertions). The endpoint list and the security design are in the [Express README](../../express/auth-system/README.md#endpoints). This page covers what is NestJS-specific.

## Run it

```bash
docker compose up -d            # from the repo root: Postgres + Mailpit
cp .env.example .env
npm install
npm run migration:run           # builds, then applies the migrations
npm run db:seed                 # admin@auth.test / admin-password
npm run start:dev               # http://localhost:3102/health
```

Emails land in Mailpit at http://localhost:8025. The environment variables are the same as in Express (`DATABASE_URL`, `JWT_PRIVATE_KEY`, `CORS_ORIGINS`, `SMTP_URL`, `MAIL_FROM`, `PUBLIC_URL`, `TRUST_PROXY`), see `.env.example`.

## Scripts

| Script | What it does |
|---|---|
| `npm run start:dev` | Start with reload |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | Boots `AppModule` against Postgres (supertest) |
| `npm run lint` | oxlint (type-aware) |
| `npm run build` | Compile to `dist/` with the Nest CLI |
| `npm run migration:generate -- src/migrations/Name` | Generate a migration from the entity changes |
| `npm run migration:run` | Apply pending migrations |
| `npm run db:seed` | Create the local admin |

The Docker image runs `typeorm migration:run` before it starts the app.

## Structure

```text
src/
├── main.ts                       global validation pipe and exception filter, trust proxy, CORS
├── app.module.ts                 TypeORM + AuthModule + AdminModule
├── data-source.ts                one config for the app and the TypeORM CLI
├── auth/
│   ├── auth.module.ts            exports the guards, JwtModule and RefreshTokensService
│   ├── auth.controller.ts        /auth routes; @Ip() for the limiter
│   ├── auth.service.ts           register, login, refresh, email flows, reset (dataSource.transaction)
│   ├── auth.guards.ts            AuthGuard (sets req.user), AdminGuard
│   ├── refresh-tokens.service.ts issue, rotate, reuse detection, logout
│   ├── email-tokens.service.ts   create, consume, verification and reset emails
│   ├── login-limiter.ts          in-memory limiter, cleared in onModuleDestroy
│   ├── *.entity.ts               RefreshToken, EmailToken
│   └── passwords.ts, secure-tokens.ts, current-user.decorator.ts
├── admin/                        AdminModule: /admin/users behind @UseGuards(AuthGuard, AdminGuard)
├── mail/mail.service.ts          nodemailer, or a log line without SMTP
├── users/user.entity.ts
├── common/                       AppException (with optional headers), exception filter, validation
├── migrations/                   Init, RefreshTokens, EmailTokens
└── seed.ts                       local admin
```

## How it maps to Express

| Express | NestJS |
|---|---|
| `prisma.$transaction(async (tx) => …)` | `dataSource.transaction(async (manager) => …)` |
| `updateMany({ where: { revokedAt: null } })` → `count` | `manager.update(Entity, { revokedAt: IsNull() }, …)` → `affected` |
| `router.use(requireAuth, requireAdmin)` | `@UseGuards(AuthGuard, AdminGuard)` on the controller |
| `res.set('Retry-After', …)`, then throw | `AppException(…, { 'Retry-After': … })`; the filter sets the headers |
| `req.ip` | `@Ip()` |
| `findUniqueOrThrow` → P2025 → 404 | `findOneBy` + a 404 `AppException` (`findOneByOrFail` would give a 500) |

## Core features

- [x] JWT authentication (15-minute access tokens)
- [x] Password hashing (argon2id instead of bcrypt)
- [x] Protected routes
- [x] Role-based access control (admin / customer)

## If time

- [x] Refresh tokens (rotation, reuse detection, logout, logout everywhere)
- [x] Password reset
- [x] Email verification
- [x] Login rate limiting
- [x] Admin user management
- [ ] Social login (Google OAuth)

## Done when

- [x] Every core feature works
- [ ] Tests pass in CI (unit and e2e smoke tests pass, full suite deferred; the Postman collection covers behaviour)
- [x] Deployed, URL added to the root README
- [x] Week 2 report written in `comparison-reports/learning-journey.md`
