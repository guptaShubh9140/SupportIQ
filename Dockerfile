# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS base
WORKDIR /app

FROM base AS frontend
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
RUN npm run build

FROM base AS backend
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY server/ ./
RUN npm run build

# CI only. The test helper launches a fresh mongod for each suite.
FROM mongo:8.0 AS db-tests
COPY --from=base /usr/local/bin/node /usr/local/bin/node
COPY --from=backend /app/server /app/server
WORKDIR /app/server
ENTRYPOINT ["sh", "-c", "exec node --import tsx --import ./test/setup-env.ts --test --test-concurrency=1 test/*.integration.ts"]

FROM base AS production-deps
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM base AS production
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 SERVE_CLIENT=true
WORKDIR /app/server
COPY --from=production-deps /app/server/node_modules ./node_modules
COPY --from=backend /app/server/package.json ./
COPY --from=backend /app/server/dist ./dist
COPY --from=backend /app/server/docs ./docs
COPY --from=frontend /app/client/dist /app/client/dist
USER node
EXPOSE 8080
HEALTHCHECK --interval=20s --timeout=5s --start-period=40s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/readyz',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "--enable-source-maps", "dist/server.js"]
