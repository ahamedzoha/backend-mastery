# Build stage: all dependencies, generate the Prisma client, compile TypeScript.
FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# Runtime stage: production dependencies, the compiled app, and what migrations need.
FROM node:24-alpine
ENV NODE_ENV=production
# Stops the Prisma CLI checking for updates (and printing a banner) on every start.
ENV CHECKPOINT_DISABLE=1
WORKDIR /app
COPY package*.json ./
# The Prisma CLI is here for `migrate deploy` only. Drop what that never uses: Studio's React UI, a
# bundled Postgres, TypeScript, and the engines for other databases. In the same RUN as the
# install, because files deleted in a later layer still count towards the image size.
RUN npm ci --omit=dev && npm cache clean --force \
  && rm -rf node_modules/@electric-sql node_modules/typescript node_modules/@typescript \
    node_modules/@types node_modules/react node_modules/react-dom node_modules/elkjs \
    node_modules/@visx node_modules/mysql2 node_modules/lodash \
  && for db in sqlserver mysql sqlite cockroachdb; do \
    rm -f node_modules/@prisma/client/runtime/*."$db".*; done
# prisma migrate deploy reads the config, the schema and the migrations folder.
COPY prisma.config.ts ./
COPY prisma ./prisma
# Fail the build, not the deploy, if a Prisma update starts needing something removed above:
# without a database the CLI must get as far as "can't reach database server" (P1001).
RUN DATABASE_URL=postgresql://x@127.0.0.1:1/x ./node_modules/.bin/prisma migrate deploy 2>&1 | grep -q P1001
COPY --from=build /app/dist ./dist
# The demo page (served by express.static).
COPY public ./public
USER node
EXPOSE 3003
# Apply pending migrations, then start the app. If a migration fails, the app
# never starts, so Coolify's health check fails and the old container keeps serving.
# `exec` replaces the shell with Node, so Node gets the stop signal, not sh.
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && exec node dist/server.js"]
