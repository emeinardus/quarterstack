// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync } from "node:fs";
import type { QuarterstackConfig } from "@quarterstack/config";
import type { ReviewRunner } from "@quarterstack/core";
import { DockerRunner, LocalRunner, OffRunner } from "./runners";

/** The runner the configuration asks for. */
export function reviewRunnerFor(config: QuarterstackConfig): ReviewRunner {
  const oauthToken = config.CLAUDE_CODE_OAUTH_TOKEN?.trim() || null;
  if (config.REVIEW_RUNNER === "docker") return new DockerRunner({ oauthToken, image: config.REVIEW_RUNNER_IMAGE, network: config.REVIEW_DOCKER_NETWORK?.trim() || null, workDir: config.REVIEW_WORK_DIR ?? null, inContainer: existsSync("/.dockerenv") });
  if (config.REVIEW_RUNNER === "local") return new LocalRunner({ oauthToken, bin: config.REVIEW_CLAUDE_BIN });
  return new OffRunner();
}
