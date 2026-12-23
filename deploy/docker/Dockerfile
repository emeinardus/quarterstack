# SPDX-License-Identifier: AGPL-3.0-only
# All-in-one image: API, worker, scheduler and the built web app in one process.

FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json tsconfig.json ./
COPY packages ./packages
COPY apps ./apps
RUN pnpm install --frozen-lockfile
RUN pnpm build
RUN pnpm --filter @quarterstack/api deploy --legacy --prod /out/api \
 && pnpm --filter @quarterstack/cli deploy --legacy --prod /out/cli \
 && cp -r apps/web/dist /out/web

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=8080 \
    QS_ENV_FILE=/data/quarterstack.env \
    QS_SUPERVISED=1 \
    QS_WEB_DIR=/app/web
# For Claude reviews: git fetches the code, the docker command starts the review containers (it needs access to a daemon, see https://github.com/emeinardus/quarterstack-docs/blob/main/content/en/reviews.md).
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=docker:28-cli /usr/local/bin/docker /usr/local/bin/docker
# The version this image was built from; empty for a build of one's own.
ARG QS_BUILD_VERSION=""
ENV QS_BUILD_VERSION=$QS_BUILD_VERSION
WORKDIR /app
COPY --from=build /out/api ./api
COPY --from=build /out/cli ./cli
COPY --from=build /out/web ./web
RUN printf '#!/bin/sh\nexec node /app/cli/dist/main.js "$@"\n' > /usr/local/bin/qs && chmod +x /usr/local/bin/qs \
 && mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--enable-source-maps", "/app/api/dist/main.js"]
