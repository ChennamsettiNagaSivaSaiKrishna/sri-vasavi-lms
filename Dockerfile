# ---- build stage: installs everything (build tools included), builds the app, then removes the build tools again
FROM node:24-alpine AS build
WORKDIR /app
# the lock file is copied too, so every build installs exactly the versions that were tested (npm ci refuses to drift from it)
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

# ---- run stage: only what the server needs, and it does not run as root
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache su-exec
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/server ./server
COPY --from=build --chown=node:node /app/client/dist ./client/dist
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
# the shell script must use Unix line endings whatever machine it was checked out on
RUN sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh && chmod +x /usr/local/bin/docker-entrypoint.sh \
 && mkdir -p /app/server/storage && chown node:node /app/server/storage
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD wget -qO- "http://127.0.0.1:${PORT:-4000}/api/health" >/dev/null || exit 1
# starts as root only to make the upload folder writable (a mounted disk is owned by root), then runs the app as the unprivileged "node" user
ENTRYPOINT ["docker-entrypoint.sh"]
# Every start first brings the database up to date (db/migrate.js only adds what is missing, so it is safe to repeat). If that step fails the app still starts.
CMD ["sh", "-c", "node server/db/migrate.js || echo 'migrate failed: starting anyway'; exec node server/src/cluster.js"]
