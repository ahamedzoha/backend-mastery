# Express · Authentication system

> **Week 2** (planned 26 Oct to 1 Nov, built 30 Nov to 1 Dec) · Express 5, Prisma 7, Zod, argon2, nodemailer · port `3002` · database `express_auth`

Live at **https://express-auth.azazahamed.com** (no SMTP there, so emails are only logged).

A complete auth server: short-lived JWT access tokens, rotating refresh tokens with reuse detection, email verification, password reset, admin user management and login rate limiting. The NestJS version in [`nestjs/auth-system`](../../nestjs/auth-system) has the same API, and both pass the same Postman collection.

## Run it

```bash
docker compose up -d            # from the repo root: Postgres + Mailpit
cp .env.example .env
npm install
npm run db:migrate              # applies the migrations
npm run db:generate             # Prisma 7: migrate dev does not generate the client
npm run db:seed                 # admin@auth.test / admin-password
npm run dev                     # http://localhost:3002/health
```

Emails (verification, password reset) land in Mailpit at http://localhost:8025.

## Environment

| Variable | What it's for |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `JWT_PRIVATE_KEY` | Signs the access tokens: base64 of an RSA private key's PEM, 2048 bits or more, or the app refuses to start. `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 \| openssl base64 -A` |
| `CORS_ORIGINS` | Other sites whose pages may call this API, comma-separated (the chat demo page). Empty: none |
| `SMTP_URL` | Where emails go (`smtp://localhost:1025` is Mailpit). Unset: the email is printed in dev, and only a warning is logged in production, because the body holds a token |
| `MAIL_FROM` | Sender address |
| `PUBLIC_URL` | Base URL for the links in emails |
| `TRUST_PROXY` | Number of reverse proxies in front of the app, so `req.ip` is the client's IP. Leave unset when clients connect directly |

## Endpoints

| Method | Path | Who | What |
|---|---|---|---|
| GET | `/health` | public | `{ "status": "ok" }` |
| GET | `/.well-known/jwks.json` | public | The public key that verifies the access tokens |
| POST | `/auth/register` | public | Creates a customer, returns `{ accessToken, refreshToken, user }` and sends a verification email |
| POST | `/auth/login` | public, rate limited | Returns `{ accessToken, refreshToken, user }`. Each login is a new session |
| POST | `/auth/refresh` | refresh token | Trades a refresh token for a new pair. Reusing an old one revokes the whole session |
| POST | `/auth/logout` | refresh token | Ends that session. 204, also for unknown tokens |
| POST | `/auth/logout-all` | logged in | Ends every session of the user |
| GET | `/auth/me` | logged in | The current user |
| GET | `/auth/verify-email?token=` | public | The link in the verification email. Shows a confirm button and changes nothing |
| POST | `/auth/verify-email` | email token | `{ token }`. Marks the address verified. JSON, or a form post from that page |
| POST | `/auth/verify-email/resend` | logged in, rate limited | New verification email. 409 if already verified |
| POST | `/auth/forgot-password` | public, rate limited | 204 whether or not the account exists. Emails a reset token if the account exists |
| POST | `/auth/reset-password` | reset token | Sets a new password and logs out every session |
| GET | `/admin/users` | admin | `q` (email or name), `role`, `page`, `pageSize` |
| GET | `/admin/users/:id` | admin | The user plus `activeSessions` |
| PATCH | `/admin/users/:id` | admin | `{ role }`. Not on yourself |
| DELETE | `/admin/users/:id/sessions` | admin | Force a logout everywhere |
| DELETE | `/admin/users/:id` | admin | Delete a user. Not yourself |

Every error has the shape `{ "error": { "code", "message" } }`.

## How it works

- **Passwords:** argon2id (19 MiB, 2 passes, 1 thread, OWASP's minimum, sized for a 384 MB container). Logins for unknown emails still verify against a dummy hash, so both failures take the same time and get the same 401.
- **Access tokens:** RS256 JWTs that last 15 minutes. Only this service has the private key. Other services verify with the published public key, so none of them can mint a token. The server never looks them up, so logout can't revoke one. That's why they are short.
- **Refresh tokens:** 32 random bytes. Only the SHA-256 hash is stored. Each login starts a token family (one per device). `/auth/refresh` revokes the token and issues the next one in a transaction, with a conditional update, so two racing requests can't both win. A token that was already used means it was copied, so the whole family is revoked. Unknown, expired and reused tokens all get the same 401.
- **Email tokens:** hashed and single-use like refresh tokens, and typed (a reset token can't verify an email). Verification lasts 24 hours, reset 1 hour, and only the newest link works.
- **Email links:** opening the link is a GET and changes nothing, because mail scanners open links on their own. The button on the page sends the POST that verifies. Creating a link retires the older ones under a per-user lock, so requests at the same moment still leave one live link.
- **Password reset:** one transaction uses up the token, sets the new hash, marks the email verified and revokes every refresh token.
- **Roles:** the role is in the access token. A promotion or demotion takes effect at the next refresh, which reads the role from the database. Admins can't demote or delete themselves, so there is always one admin.
- **Email limits:** 5 requested emails per inbox and 50 per IP every hour, counted before the account lookup, so a 429 `TOO_MANY_REQUESTS` doesn't reveal whether the account exists.
- **Login limits:** in memory, 15-minute windows. 5 failed logins per IP + email, 100 per IP. Attempts are counted before argon2 runs, so a parallel burst can't slip through. A successful login doesn't count. Blocked requests get 429 `TOO_MANY_ATTEMPTS` with `Retry-After`, even with the right password. Several instances would need the counters in Redis.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Start with reload (`tsx watch`), loads `.env` |
| `npm test` | Vitest smoke tests (supertest, no server or database) |
| `npm run lint` | oxlint |
| `npm run build` | Generate the Prisma client, compile to `dist/` |
| `npm start` | Run the compiled app |
| `npm run db:migrate` | Create and apply a migration (`prisma migrate dev`) |
| `npm run db:generate` | Generate the Prisma client (run it after every migration) |
| `npm run db:seed` | Create the local admin |
| `npm run db:studio` | Browse the database in Prisma Studio |

The Docker image runs `prisma migrate deploy` before it starts the app.

## Structure

```text
src/
├── server.ts / app.ts        HTTP server, Express app (trust proxy, CORS, routers)
├── routes/auth.ts            register, login, refresh, logout, email flows, me
├── routes/admin.ts           /admin/users, behind requireAuth + requireAdmin
├── middleware/auth.ts        requireAuth (sets req.user), requireAdmin
├── middleware/errors.ts      404 + the one error handler
├── lib/passwords.ts          argon2id + the dummy hash
├── lib/auth.ts               sign and verify access tokens
├── lib/refresh-tokens.ts     issue, rotate, reuse detection, logout
├── lib/email-tokens.ts       create, consume, verification and reset emails
├── lib/secure-tokens.ts      random token + SHA-256 hash
├── lib/mailer.ts             nodemailer, or a log line without SMTP
├── lib/login-limiter.ts      in-memory login rate limiter
└── lib/db.ts, errors.ts, validation.ts
prisma/schema.prisma          User, RefreshToken, EmailToken
prisma/seed.ts                local admin
```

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
- [ ] Tests pass in CI (smoke tests pass, full suite deferred; the Postman collection covers behaviour)
- [x] Deployed, URL added to the root README
- [x] Week 2 report written in `comparison-reports/learning-journey.md`
