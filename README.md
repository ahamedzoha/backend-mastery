# Backend Mastery

**Express.js + NestJS dual track.** Four projects, each built twice (once per framework), started on 19 October 2026. The plan was one project per week and a demo on 16 November. It has taken longer, and the demo moves to after week 4.

| | |
|---|---|
| Frameworks | Express 5 · NestJS 12 |
| Language / runtime | TypeScript · Node.js 24 LTS |
| Data | PostgreSQL 17 · Prisma 7 (Express) · TypeORM (NestJS) |
| Validation | Zod (Express) · Standard Schema with Zod (NestJS) |
| Tooling | Vitest · oxlint · Docker · GitHub Actions |

---

## Contents

- [Schedule and status](#schedule-and-status)
- [Scorecard](#scorecard)
- [Repository layout](#repository-layout)
- [Getting started](#getting-started)
- [Ports and databases](#ports-and-databases)
- [Scripts](#scripts)
- [Testing and CI](#testing-and-ci)
- [Deployment](#deployment)
- [Progress tracking](#progress-tracking)
- [Conventions](#conventions)
- [Setup notes and gotchas](#setup-notes-and-gotchas)

---

## Schedule and status

| Week | Planned | Built | Project | Express | NestJS | Status |
|---|---|---|---|---|---|---|
| 1 | 19 to 25 Oct | 19 Oct to 18 Nov | E-commerce API | [`express/ecommerce-api`](express/ecommerce-api) | [`nestjs/ecommerce-api`](nestjs/ecommerce-api) | 🔵 Built and deployed, key logic tested |
| 2 | 26 Oct to 1 Nov | 30 Nov to 8 Dec | Authentication system | [`express/auth-system`](express/auth-system) | [`nestjs/auth-system`](nestjs/auth-system) | 🔵 Built and deployed, key logic tested |
| 3 | 2 to 8 Nov | 15 Dec | Real-time chat | [`express/realtime-chat`](express/realtime-chat) | [`nestjs/realtime-chat`](nestjs/realtime-chat) | 🔵 Built and deployed, key logic tested |
| 4 | 9 to 15 Nov | | SaaS platform + microservices | [`express/saas-platform`](express/saas-platform) | [`nestjs/saas-platform`](nestjs/saas-platform) | ⚪ Not started |
| | 16 Nov | after week 4 | **Demo** | | | |

Status key: ⚪ not started · 🟡 scaffolded · 🔵 in progress · 🟢 built, tested and deployed

Each project folder has a README with its feature checklist (core features first, extras marked *if time*).

---

## Scorecard

A project counts as done in a framework when it is **built** (every core feature works), **tested** (suite passes in CI) and **deployed** (live URL below).

| Project | Express | NestJS |
|---|---|---|
| E-commerce API | ☑ built · ☐ tested · ☑ deployed | ☑ built · ☐ tested · ☑ deployed |
| Auth system | ☑ built · ☐ tested · ☑ deployed | ☑ built · ☐ tested · ☑ deployed |
| Real-time chat | ☑ built · ☐ tested · ☑ deployed | ☑ built · ☐ tested · ☑ deployed |
| SaaS + microservices | ☐ built · ☐ tested · ☐ deployed | ☐ built · ☐ tested · ☐ deployed |

Plus: ☐ 4 weekly reports (weeks 1 to 3 done) · ☐ 3 comparison reports (weeks 1 to 3 filled in) · ☐ demo

### Live demos

| Project | Express | NestJS |
|---|---|---|
| E-commerce API | [express-ecommerce.azazahamed.com](https://express-ecommerce.azazahamed.com/products) | [nest-ecommerce.azazahamed.com](https://nest-ecommerce.azazahamed.com/products) |
| Auth system | [express-auth.azazahamed.com](https://express-auth.azazahamed.com/health) | [nest-auth.azazahamed.com](https://nest-auth.azazahamed.com/health) |
| Real-time chat | [express-chat.azazahamed.com](https://express-chat.azazahamed.com) (demo page) | [nest-chat.azazahamed.com](https://nest-chat.azazahamed.com) (demo page) |
| SaaS + microservices | _not deployed yet_ | _not deployed yet_ |

### Chat demo

Both chat apps serve the same demo page at their root URL:

- **Express:** https://express-chat.azazahamed.com (accounts from https://express-auth.azazahamed.com)
- **NestJS:** https://nest-chat.azazahamed.com (accounts from https://nest-auth.azazahamed.com)

Create an account, pick a room, then open a second window (each tab keeps its own session) with another account and chat with yourself. Messages, join and leave notices, and the online list update live. The **Socket events** panel shows every Socket.IO event and ack as it happens.

![Chat demo: two users in a room, with the live Socket.IO event log](docs/images/chat-demo-desktop.png)

<p>
  <img src="docs/images/chat-demo-mobile-dark.png" alt="Chat demo on a phone, dark mode" width="260" />
  &nbsp;
  <img src="docs/images/chat-demo-signin.png" alt="Sign in with an account from the auth service" width="520" />
</p>

The page is plain HTML, CSS and JS (`express/realtime-chat/public`, identical in `nestjs/realtime-chat/public`), with no build step. The protocol is in the [Express chat README](express/realtime-chat/README.md#protocol).

---

## Repository layout

```text
backend-mastery/
├── express/
│   ├── ecommerce-api/        week 1 · live
│   ├── auth-system/          week 2 · live
│   ├── realtime-chat/        week 3 · live
│   └── saas-platform/        week 4
├── nestjs/
│   ├── ecommerce-api/        week 1 · live
│   ├── auth-system/          week 2 · live
│   ├── realtime-chat/        week 3 · live
│   └── saas-platform/        week 4
├── comparison-reports/
│   ├── architecture-comparison.md
│   ├── performance-benchmarks.md
│   └── learning-journey.md   weekly reports
├── docker/postgres-init.sql  creates one database per project
├── postman/                  API collections (one per project) + environments
├── tools/chat-smoke/         Socket.IO behaviour check for both chat apps
├── docker-compose.yml        local Postgres + Mailpit
└── .github/workflows/ci.yml  lint, test, build for every project
```

Every project is a standalone app with its own `package.json`, tests, `Dockerfile` and `.env.example`, so each one can be deployed on its own.

---

## Getting started

### Prerequisites

- **Node.js 24** (`nvm use` reads `.nvmrc`) and npm 11
- **Docker** for the local database

### 1. Start Postgres

```bash
docker compose up -d
```

This starts PostgreSQL 17 on `localhost:5432` (user `postgres`, password `postgres`) and creates the eight project databases on first run. It also starts Mailpit, which catches every email the apps send: SMTP on `localhost:1025`, inbox at http://localhost:8025.

### 2. Run a project

```bash
# Express
cd express/ecommerce-api
cp .env.example .env
npm install
npm run dev          # http://localhost:3001/health

# NestJS
cd nestjs/ecommerce-api
cp .env.example .env
npm install
npm run start:dev    # http://localhost:3101/health
```

### 3. Start a new project (weeks 2 to 4)

- **Express:** copy the setup from `express/ecommerce-api` (`package.json` scripts, `tsconfig.json`, `prisma.config.ts`, `src/app.ts`, error middleware, `Dockerfile`), then build the features.
- **NestJS:** `npx @nestjs/cli@latest new <name> -p npm -g` inside `nestjs/` (it scaffolds ESM, Vitest and oxlint by default), then copy `src/env.ts`, the Observe setup and the global validation pipe from `nestjs/ecommerce-api`.
- Add the project to the matrix in `.github/workflows/ci.yml`.

---

## Ports and databases

| Project | Express port | Express database | NestJS port | NestJS database |
|---|---|---|---|---|
| E-commerce API | 3001 | `express_ecommerce` | 3101 | `nest_ecommerce` |
| Auth system | 3002 | `express_auth` | 3102 | `nest_auth` |
| Real-time chat | 3003 | `express_chat` | 3103 | `nest_chat` |
| SaaS platform | 3004 | `express_saas` | 3104 | `nest_saas` |

---

## Scripts

| Task | Express | NestJS |
|---|---|---|
| Develop with reload | `npm run dev` | `npm run start:dev` |
| Unit tests | `npm test` | `npm test` |
| End-to-end tests (real Postgres) | `npm run test:e2e` | `npm run test:e2e` |
| Lint | `npm run lint` | `npm run lint` |
| Build | `npm run build` | `npm run build` |
| Run the build | `npm start` | `npm run start:prod` |
| Database migration | `npm run db:migrate`, then `npm run db:generate` | `npm run migration:generate -- src/migrations/Name`, then `npm run migration:run` |

---

## Testing and CI

- **Vitest** everywhere. `npm test` runs the fast tests that need no database: Express calls the app through supertest without starting a server, and NestJS runs its unit tests (`*.spec.ts`).
- **End-to-end tests** (`npm run test:e2e`) run each app against real Postgres, because the logic that matters most only exists in the database: races, conditional updates and row locks. They cover checkout can't oversell, one cart makes one order, cancel returns stock once, a reused refresh token revokes its family, email links work once, the login limiter blocks the sixth attempt, and the chat's ack errors (not in room, expired token, bad input, bad handshake). Chat tests use real Socket.IO clients. They use `<your DATABASE_URL's database>_test`, which is dropped and rebuilt from the migrations on every run, so your dev data is never touched.
- **CI** (`.github/workflows/ci.yml`) runs `lint`, `test`, `test:e2e` (where present) and `build` for every project in the matrix, on each push to `main` and each pull request.
- **Postman** ([`postman/`](postman)): one collection per project with tests, token handling and an environment per framework. See [`postman/README.md`](postman/README.md).

---

## Deployment

Each project has a two-stage `Dockerfile`: the build stage installs everything and compiles, and the runtime stage ships production dependencies and `dist/` only, on Node 24, as a non-root user.

| Platform | Notes |
|---|---|
| Coolify (own server) | Free, runs all 8, supports WebSockets |
| Railway | Paid after trial |
| Render (`onrender.com`) | Free tier sleeps when idle |
| Fly.io | Containers, supports WebSockets |
| DigitalOcean App Platform | Paid |

Not used: Heroku (no free tier), Cyclic (shut down), Vercel for the chat apps (functions can't hold WebSocket connections).

### How the live apps run (Coolify)

The apps run on Coolify on our own server, in a Coolify project called `backend-mastery`.

- **Builds:** Coolify clones this repo and builds each app from its own `Dockerfile`. Each app has a base directory such as `/express/ecommerce-api`, a `/health` check and a 384 MB memory limit. HTTPS comes from Coolify's proxy.
- **Redeploys:** a GitHub webhook tells Coolify about every push to `main`. Each app only redeploys when the push changes its own folder (Coolify **watch paths**, for example `express/ecommerce-api/**`). A push that only touches docs or `postman/` deploys nothing.
- **Database:** one private PostgreSQL 17 resource, `backend-mastery-db`, with one database per app (`express_ecommerce`, `nest_ecommerce`, `express_auth`, `nest_auth`, `express_chat`, `nest_chat`), the same layout as `docker/postgres-init.sql`. A new project adds its own database there.
- **Config:** `DATABASE_URL` is set per app in Coolify, never in git, plus `JWT_SECRET` for the e-commerce apps. The auth apps get `JWT_PRIVATE_KEY`, `CORS_ORIGINS` (their chat app's URL), `PUBLIC_URL` (links in emails) and `TRUST_PROXY=1`. They have no `SMTP_URL`, so they don't send email: each email is replaced by a warning in the log. The chat apps get `AUTH_URL` and no secret: they verify tokens with the public key their auth app publishes. WebSockets pass through Cloudflare and Coolify's proxy with no extra setup.
- **Migrations:**
  - **NestJS e-commerce:** Coolify runs `npx typeorm migration:run -d dist/data-source.js` as the post-deployment command.
  - **NestJS auth and chat:** the container runs `typeorm migration:run` when it starts, the same pattern as Express.
  - **Express:** the container runs `prisma migrate deploy` when it starts, before the app. If a migration fails, the app never starts, the health check fails and Coolify keeps the old container.
- **Admin login:** the live databases were seeded, then the admin's password was replaced, since the seed's password is public here.

---

## Progress tracking

**Daily, on build days**
- [ ] Express feature implemented and tested
- [ ] NestJS feature implemented and tested
- [ ] Both deployed to staging
- [ ] Code comparison notes written
- [ ] Learning insights recorded

**Weekly, every Sunday:** add the week's report to [`comparison-reports/learning-journey.md`](comparison-reports/learning-journey.md) (Express strengths, challenges and learnings, the same for NestJS, the framework comparison, next week's focus).

**End of week 4:** fill in [`architecture-comparison.md`](comparison-reports/architecture-comparison.md) and [`performance-benchmarks.md`](comparison-reports/performance-benchmarks.md).

---

## Conventions

- **Commits:** small and meaningful, as the work happens, spread across real days. One feature or fix per commit.
- **Branches:** one branch per feature, merged through a pull request.
- **Same features in both frameworks:** a feature isn't done until it works in Express and in NestJS.
- **Secrets:** never committed. Each project has a `.env.example`. Copy it to `.env` locally.
- **Errors:** one JSON shape in both frameworks, `{ "error": { "code", "message" } }`.

---

## Setup notes and gotchas

Found while scaffolding on 2026-10-19, plus the fixes to the original plan.

| Topic | Note |
|---|---|
| Node | Node 24 LTS. Node 18 (in the original plan) is end-of-life, and NestJS 12 needs 20.19+ |
| Prisma version | `npm i prisma` with no version installs **8.0.0-rc** (the `latest` tag), while `@prisma/client` latest is 7.10.1. Always pin both: `prisma@7 @prisma/client@7` |
| Prisma init | `prisma init` (7.10) also writes AI-agent skill folders (`.agents`, `.claude`, `.windsurf`). The Express project writes `prisma.config.ts` and the schema by hand instead |
| Express setup | No `express-generator` (old JavaScript template). No `asyncHandler`, since Express 5 forwards async errors itself |
| NestJS scaffold | `nest new` run non-interactively gives an ESM project with Vitest and oxlint |
| NestJS Observe | `nest new --observe` hardcodes placeholder keys in `app.module.ts`. Here the keys come from `.env` instead |
| npm audit | `@nestjs/mau` (dev tool behind `nest deploy`) pulled in a vulnerable `undici`. Removed, now 0 vulnerabilities |
| TypeScript | Express projects use TypeScript 7. NestJS projects keep TypeScript 6, which the Nest CLI pins |
| Socket.IO | `socket.io` ships its own types. Don't install `@types/socket.io` |
| Dockerfile | The original copied production deps only and never built `dist/`, so it couldn't start. Fixed with a build stage |
| CI | `actions/checkout@v5` and `actions/setup-node@v5` on Node 24 (the original used `@v3` and Node 18) |
