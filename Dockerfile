# Dial: the session server, serving the built web app on the same origin.
FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable
COPY . .
# The video package (Remotion) isn't needed to run the demo.
RUN pnpm install --frozen-lockfile --filter "@dial/server..." --filter "@dial/web..." \
 && pnpm --filter @dial/web build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY --from=build /app /app
EXPOSE 8080
WORKDIR /app/apps/server
CMD ["node_modules/.bin/tsx", "src/index.ts"]
