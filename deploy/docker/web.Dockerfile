# SPDX-License-Identifier: AGPL-3.0-only
# Web app only, for running the frontend separately from the backend (e.g. backend on a serverless platform).
# Set QD_API_URL to the backend's API base, e.g. https://api.example.org/api

FROM node:22-bookworm-slim AS build
RUN corepack enable
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web ./apps/web
# The example data is shared with the command line.
COPY packages/core/src/demo.ts ./packages/core/src/demo.ts
RUN pnpm install --frozen-lockfile --filter @quarterdeck/web
RUN pnpm --filter @quarterdeck/web build

FROM nginx:1.27-alpine
COPY --from=build /src/apps/web/dist /usr/share/nginx/html
COPY deploy/docker/web.nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/docker/web.security-headers.conf /etc/nginx/qd-security-headers.conf
COPY deploy/docker/web-entrypoint.sh /docker-entrypoint.d/40-quarterdeck-config.sh
RUN chmod +x /docker-entrypoint.d/40-quarterdeck-config.sh
EXPOSE 80
