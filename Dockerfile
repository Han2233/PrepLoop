FROM node:22-bookworm-slim AS dependencies
WORKDIR /app
RUN npm install --global pnpm@10.33.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM dependencies AS build
ENV NEXT_TELEMETRY_DISABLED=1
COPY tsconfig.json next.config.ts ./
COPY src ./src
COPY scripts/worker.ts scripts/migrate.ts ./scripts/
COPY --chmod=0644 content/interview-bank.json ./content/interview-bank.json
COPY content/roles ./content/roles
COPY content/knowledge-cards ./content/knowledge-cards
COPY content/core-lessons ./content/core-lessons
COPY drizzle ./drizzle
RUN mkdir -p public && pnpm build
# The worker shares the full production dependency tree with the standalone server.
RUN rm -rf .next/standalone/node_modules && CI=true pnpm install --frozen-lockfile --prod --offline

FROM node:22-bookworm-slim
RUN apt-get -o Acquire::Retries=4 update && apt-get -o Acquire::Retries=4 install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/content ./content
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/src ./src
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/tsconfig.json ./tsconfig.json
RUN mkdir -p .next/cache /data && chown -R node:node .next/cache /data
USER node
# Verify the worker can read and validate the shipped bank and core lessons as the runtime user.
RUN node --import tsx -e "require('./src/server/domain/public-bank.ts'); const { loadCoreLessons } = require('./src/server/content/core-lessons.ts'); loadCoreLessons().then(r => { if (r.length < 1) process.exit(1); console.log('core-lessons:', r.length); });"
EXPOSE 3000
CMD ["node", "server.js"]
