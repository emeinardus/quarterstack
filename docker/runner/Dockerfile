# SPDX-License-Identifier: AGPL-3.0-only
#
# The container a Claude review runs in (REVIEW_RUNNER=docker). It holds Claude Code and nothing else:
# no git, no shell tools beyond the base image, no Quarterstack code and no secrets.
#
# Build:  docker build -t quarterstack-runner:1 docker/runner
# The version is pinned: what the read-only rules of a review allow was checked with it (https://github.com/emeinardus/quarterstack-docs/blob/main/content/en/reviews.md). Another one:
#   --build-arg CLAUDE_CODE_VERSION=<version>
FROM node:22-bookworm-slim

ARG CLAUDE_CODE_VERSION=2.1.354
RUN npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
 && npm cache clean --force \
 && rm -rf /var/lib/apt/lists/*

# uid/gid 1000 is the user "node" of the base image; Quarterstack starts the container with --user 1000:1000.
USER 1000:1000
WORKDIR /work
ENV HOME=/home/runner \
    DISABLE_AUTOUPDATER=1 \
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
ENTRYPOINT []
CMD ["claude", "--version"]
