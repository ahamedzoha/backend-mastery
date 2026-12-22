# Build stage: all dependencies, compile with the Nest CLI.
FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# Runtime stage: production dependencies and the compiled app only.
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
# The demo page (served with useStaticAssets).
COPY public ./public
USER node
EXPOSE 3103
# Apply pending migrations (compiled into dist/migrations), then start the app. If a migration
# fails, the app never starts, so Coolify's health check fails and the old container keeps serving.
# `exec` replaces the shell with Node, so Node gets the stop signal, not sh.
CMD ["sh", "-c", "./node_modules/.bin/typeorm migration:run -d dist/data-source.js && exec node dist/main.js"]