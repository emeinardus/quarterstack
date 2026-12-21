// SPDX-License-Identifier: AGPL-3.0-only
import type { ReviewJob } from "@quarterdeck/core";

/**
 * The arguments of `claude` for a review. Read-only tools, no questions (anything not allowed is refused), no MCP servers,
 * no slash commands, nothing kept on disk. The system prompt comes from a file so a long skill is no problem.
 */
export function claudeArgs(job: ReviewJob, systemPromptFile: string): string[] {
  const args = [
    "-p",
    job.prompt,
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(job.schema),
    "--allowedTools",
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
