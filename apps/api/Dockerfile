# Production image for the API. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t schoolos-api .
FROM node:22-slim AS build
WORKDIR /repo
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile --filter @erp/api... && pnpm --filter @erp/api build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /repo/apps/api/dist ./dist
COPY --from=build /repo/apps/api/drizzle ./drizzle
COPY --from=build /repo/apps/api/package.json ./package.json
COPY --from=build /repo/node_modules ./node_modules
EXPOSE 4000
# Run migrations, then start. Secrets come from the environment (see apps/api/.env.example).
CMD ["sh", "-c", "node dist/db/migrate.js && node dist/server.js"]
