# Backend image for the API, keeper and indexer. One image; the SERVICE variable picks the process.
# The web app is deployed separately (Vercel) and is not built here.
FROM node:22-bookworm-slim
ENV CI=true COREPACK_ENABLE_DOWNLOAD_PROMPT=0 PNPM_HOME=/pnpm PATH=/pnpm:$PATH NODE_ENV=production
RUN corepack enable
WORKDIR /app

# Copy only what the services need, by name. Planning documents, local databases, wallets and
# env files are never in these paths, and .dockerignore excludes them again as a second guard.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json tsconfig.json ./
COPY scripts ./scripts
COPY packages ./packages
COPY workers ./workers
COPY apps/api ./apps/api
COPY apps/web/package.json ./apps/web/package.json
RUN pnpm install --frozen-lockfile --prod=false \
  && node scripts/bundle.mjs apps/api/src/server.ts apps/api/dist/server.js \
  && node scripts/bundle.mjs workers/keeper/src/main.ts workers/keeper/dist/main.js \
  && node scripts/bundle.mjs workers/indexer/src/main.ts workers/indexer/dist/main.js

# The API applies database migrations before it starts serving.
CMD ["sh", "-c", "case \"$SERVICE\" in api) pnpm db:migrate && cd apps/api && exec node dist/server.js ;; keeper) cd workers/keeper && exec node dist/main.js ;; indexer) cd workers/indexer && exec node dist/main.js ;; *) echo 'Set SERVICE to api, keeper or indexer.' >&2; exit 1 ;; esac"]
