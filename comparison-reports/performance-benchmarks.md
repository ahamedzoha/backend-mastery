# Performance benchmarks

Same endpoint, same machine, same data, warm-up first. Compare the two frameworks against each other. Small gaps on a laptop are noise.

**Tool:** autocannon 8.0.0 · **Machine:** Apple M5 (10 cores, 24 GB), macOS · **Node:** 24.16.0 · **Database:** PostgreSQL 17 in Docker on the same machine

## E-commerce API (week 1), 30 November 2026

Median of 3 rounds. 50 connections, except login (10). Latency in milliseconds.

| Endpoint | Framework | Requests/sec | p50 | p90 | p99 |
|---|---|---:|---:|---:|---:|
| `GET /health` (no database) | Express | **74,404** | 0 | 0 | 1 |
| | NestJS | 36,377 | 1 | 1 | 2 |
| `GET /products` (page 1 of 1,000) | Express | **5,439** | 8 | 10 | 12 |
| | NestJS | 3,775 | 13 | 14 | 16 |
| `GET /products?q=item&inStock=true&sort=price_asc&page=3` | Express | **4,433** | 11 | 12 | 14 |
| | NestJS | 3,415 | 14 | 16 | 19 |
| `GET /products/500` | Express | 10,380 | 4 | 5 | 6 |
| | NestJS | **11,059** | 4 | 5 | 6 |
| `POST /auth/login` (10 connections) | Express | 19.3 | 503 | 507 | 656 |
| | NestJS | 19.1 | 506 | 523 | 1,217 |

No non-2xx responses, errors or timeouts in any of these runs. The three rounds of each test were within 2% of each other, apart from one NestJS filtered-list round (7% lower).

| Docker image (built from each project's `Dockerfile`, arm64) | Express | NestJS |
|---|---:|---:|
| Total image | 767 MB | **325 MB** |
| Production `node_modules` layer | 414 MB | 77 MB |

## What the numbers say

- **Framework overhead is real, but only shows with no I/O.** On `/health`, NestJS handles half as many requests as Express (36k vs 74k req/s). That is the cost of Nest's layers (the router, guards, pipes, interceptors and the exception filter chain) sitting on top of Express. Once a request touches the database, that cost turns into a few milliseconds.
- **List endpoints: Express is 30 to 45% faster.** The framework gap alone is 1 to 2 ms per request, which can't explain 5 ms of extra p50. So most of the gap is probably in the data layer. One guess is that TypeORM's query builder (`leftJoin` + `addSelect`, then entity hydration) costs more for 20 rows than Prisma's client. Not profiled yet.
- **Single-row lookup: NestJS is about 6% faster.** That's close to noise. With only one row there's little mapping work, so the extra framework layers and the ORM even out. Not profiled yet.
- **Login is bcrypt-bound in both.** `bcryptjs` is pure JavaScript with cost 10. One compare takes about 50 ms and blocks the event loop, so each process tops out at about 19 logins/s whatever the framework. At 50 connections, both hit autocannon's 10 s timeout for about 23 requests per 15 s round, because requests just queue up. Fixes for week 2: the native `bcrypt` package (it hashes on the libuv thread pool), or argon2.
- **Image size: Express is 2.4× larger.** The Express container runs `prisma migrate deploy` when it starts, so the full `prisma` CLI is a production dependency. That pulls in Prisma Studio, `@prisma/dev` (PGlite), `effect` and TypeScript, which make up most of the 337 MB difference in the dependency layer. NestJS runs its migrations with the `typeorm` CLI that ships inside the `typeorm` package. One way to fix it: run migrations from a separate one-off image or job, and keep only `@prisma/client` + `@prisma/adapter-pg` in the app image.
  **Update, 24 December 2026:** the Express images are now about 580 MB, down from about 770 MB, with migrations still running on start. The Dockerfiles delete what `migrate deploy` never uses (Studio's React UI, PGlite, TypeScript, the engines for other databases), and the build fails if Prisma starts needing any of it. The rest of the gap is the CLI itself, which loads Studio's core and `effect` on every start.

**Bottom line:** for real endpoints, the ORM matters more than the framework. Nothing here is a reason to choose one framework over the other for an API at this scale. Both serve thousands of database-backed requests per second from one process.

## How each run was done

- **Builds:** each app ran as its production build (`npm run build`, then `node dist/server.js` / `node dist/main.js`) with `NODE_ENV=production`. One process each, no cluster. Both servers were running, but only one was under load at a time.
- **Data:** separate databases `express_bench` and `nest_bench` (the dev databases were not touched), migrated and seeded, plus the same 990 generated products inserted by SQL in each. 1,000 products in 3 categories, then `ANALYZE`. Both APIs returned byte-identical `GET /products` bodies (4,726 bytes).
- **Load:** `autocannon` through its Node API. For each endpoint and framework, a 5 s warm-up, then three 15 s rounds. The table shows the median round. Read endpoints used 50 connections. Login used 10 connections (the 50-connection run is described above).
- **Image size:** `docker build` of each project's `Dockerfile`, size from `docker image inspect`.
- **Caveats:** a laptop, with Postgres in Docker on the same machine, so the network costs nothing and the load generator competes for CPU. Treat the relative gaps as the result, not the absolute numbers.

## Auth system (week 2)

8 December 2026, same machine and method as week 1: production builds, one process each, median of 3 × 15 s rounds after a 5 s warm-up. Separate databases (`bench_express`, `bench_nest`), seeded with the admin only.

| Endpoint | Framework | Requests/sec | p50 | p90 | p99 |
|---|---|---:|---:|---:|---:|
| `POST /auth/login` (10 connections) | Express | 280 | 35 | 40 | 45 |
| | NestJS | 279 | 35 | 40 | 49 |
| `GET /auth/me` (50 connections) | Express | 14,262 | 3 | 4 | 5 |
| | NestJS | **15,169** | 3 | 3 | 4 |

| Docker image (arm64) | Express | NestJS |
|---|---:|---:|
| Total image | 773 MB | **328 MB** |
| Production `node_modules` layer | 419 MB | 80 MB |

- **argon2 made login about 14× faster than week 1's bcryptjs:** 280 against 19 logins/s, at much stricter settings (argon2id with 19 MiB, against bcrypt cost 10). The `argon2` package hashes on libuv's thread pool, so the hashes run in parallel instead of blocking the event loop. Login is now limited by CPU and the thread pool (4 threads by default), not by the framework, and the two are equal.
- **`/auth/me` is close.** It verifies a JWT and looks up a user by primary key. NestJS is 6% faster, the same pattern as week 1's single-product lookup.
- **Login had a few 429s under load (19 in Express and 5 in NestJS, out of about 4,200 requests in the median round):** 10 parallel logins for the same account from one IP can briefly have more than 5 attempts in flight. The limiter counts an attempt before argon2 and only clears it on success, which is what stops parallel guessing. A real user never has 5 logins in flight. The rates above include those responses, which are under 0.5% of the total.
- **Image size is unchanged from week 1** (773 MB against 328 MB), for the same reason: the Prisma CLI ships in the Express image to run `prisma migrate deploy` on start.

## Real-time chat (week 3)

15 December 2026, same machine. Production builds (`NODE_ENV=production`), one process each, separate databases (`chat_express`, `chat_nest`). Every message is saved to Postgres before it is broadcast. The load client is one Node process with `socket.io-client` 4.8.4 over WebSocket.

**Setup:** 100 listening sockets and 10 sending sockets, all joined to `general`.
- **Latency:** one sender sends 300 messages one at a time, each waiting for its ack. Each delivery's time is measured from send to receipt, across all 100 listeners (30,000 samples).
- **Throughput:** the 10 senders send as fast as their acks come back, for 10 s, after a 10 s warm-up. The table shows the median of 3 rounds.

| Framework | Messages/s | Deliveries/s (× 100 listeners) | Latency p50 | p90 | p99 |
|---|---:|---:|---:|---:|---:|
| Express | **2,621** | **262,090** | **1.7 ms** | 2.3 ms | 2.7 ms |
| NestJS | 2,281 | 228,130 | 1.9 ms | 2.6 ms | 3.3 ms |

The rounds were within 4% of each other (Express 2,582 to 2,681, NestJS 2,269 to 2,289).

| Docker image (arm64) | Express | NestJS |
|---|---:|---:|
| Total image | 771 MB | **328 MB** |

- **Express handles about 15% more messages.** Each message pays for a validation, an insert and a broadcast. Nest adds its gateway layer (decorator-based dispatch, parameter resolution) on every event, so the gap looks like the week 1 `/health` overhead, diluted by the database write.
- **Latency is low in both, for 100 clients on one machine.** Fan-out to 100 sockets costs about 2 ms. The load client competes with the server for CPU, so treat the absolute numbers as a lower bound for this hardware and the relative gap as the result.
- **One process holds all of this.** Socket.IO keeps rooms in memory. Scaling out needs the Redis adapter, and the throughput would then also depend on Redis.
