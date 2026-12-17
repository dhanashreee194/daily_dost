FROM node:22-bookworm-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/desktop/package.json apps/desktop/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/sync/package.json packages/sync/package.json

RUN npm ci

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/sync packages/sync
COPY apps/web apps/web
COPY deploy/vps/Caddyfile deploy/vps/Caddyfile

ARG APP_VERSION=dev
ARG VCS_REF=unknown
ARG VITE_API_URL=

ENV APP_VERSION="${APP_VERSION}"
ENV VCS_REF="${VCS_REF}"
ENV VITE_API_URL="${VITE_API_URL}"

RUN npm run build -w @simplecrm/shared \
  && npm run build -w @simplecrm/sync \
  && npm run build -w @simplecrm/web \
  && node -e "require('node:fs').writeFileSync('apps/web/dist/version.json', JSON.stringify({ version: process.env.APP_VERSION, revision: process.env.VCS_REF }) + '\\n')"

FROM caddy:2-alpine AS runtime

ARG APP_VERSION=dev
ARG VCS_REF=unknown

LABEL org.opencontainers.image.title="SimpleCRM Web" \
  org.opencontainers.image.version="${APP_VERSION}" \
  org.opencontainers.image.revision="${VCS_REF}"

COPY --from=build /app/apps/web/dist /srv
COPY --from=build /app/deploy/vps/Caddyfile /etc/caddy/Caddyfile
