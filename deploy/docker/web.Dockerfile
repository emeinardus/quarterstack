# SPDX-License-Identifier: AGPL-3.0-only
# Web app only, for running the frontend separately from the backend (e.g. backend on a serverless platform).
# Set QS_API_URL to the backend's API base, e.g. https://api.example.org/api

FROM node:22-bookworm-slim AS build
RUN corepack enable
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web ./apps/web
RUN pnpm install --frozen-lockfile --filter @quarterstack/web
RUN pnpm --filter @quarterstack/web build

FROM nginx:1.27-alpine
COPY --from=build /src/apps/web/dist /usr/share/nginx/html
COPY deploy/docker/web.nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/docker/web.security-headers.conf /etc/nginx/qs-security-headers.conf
COPY deploy/docker/web-entrypoint.sh /docker-entrypoint.d/40-quarterstack-config.sh
RUN chmod +x /docker-entrypoint.d/40-quarterstack-config.sh
EXPOSE 80
