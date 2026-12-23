// SPDX-License-Identifier: AGPL-3.0-only
import type { ReviewJob } from "@quarterstack/core";

/**
 * The arguments of `claude` for a review. Only the three reading tools exist (`--tools`), and nothing is allowed in advance:
 * reading inside of the working directory needs no permission, everything else would have to ask and is refused by
 * `dontAsk`. Do not add `--allowedTools Read`, it would open every file of the machine. No MCP servers, no slash commands,
 * nothing kept on disk. The system prompt comes from a file so a long skill is no problem.
 */
export function claudeArgs(job: ReviewJob, systemPromptFile: string): string[] {
  const args = [
    "-p",
    job.prompt,
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(job.schema),
    "--tools",
    "Read,Grep,Glob",
    "--permission-mode",
    "dontAsk",
    "--max-turns",
    String(job.maxTurns),
    "--append-system-prompt-file",
    systemPromptFile,
    "--no-session-persistence",
    "--disable-slash-commands",
    "--strict-mcp-config",
  ];
  if (job.model) args.push("--model", job.model);
  return args;
}
