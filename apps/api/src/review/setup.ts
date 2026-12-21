// SPDX-License-Identifier: AGPL-3.0-only
import type { QuarterdeckConfig } from "@quarterdeck/config";
import type { ReviewRunner } from "@quarterdeck/core";
import { DockerRunner, LocalRunner, OffRunner } from "./runners";

/** The runner the configuration asks for. */
export function reviewRunnerFor(config: QuarterdeckConfig): ReviewRunner {
  const oauthToken = config.CLAUDE_CODE_OAUTH_TOKEN?.trim() || null;
  if (config.REVIEW_RUNNER === "docker") return new DockerRunner({ oauthToken, image: config.REVIEW_RUNNER_IMAGE, network: config.REVIEW_DOCKER_NETWORK?.trim() || null });
  if (config.REVIEW_RUNNER === "local") return new LocalRunner({ oauthToken, bin: config.REVIEW_CLAUDE_BIN });
  return new OffRunner();
}
