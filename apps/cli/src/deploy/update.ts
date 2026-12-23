// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync, writeFileSync } from "node:fs";
import { parseDocument } from "yaml";
import type { Io } from "../commands";
import { loadSpec, SPEC_FILE, type DeployDeps } from "./command";
import { compareVersions, DeployError, githubHeaders, type Http } from "./release";
import { parseSpec, readSecrets, SpecError } from "./spec";

const BRANCH = "quarterstack-update";

interface GitHubRelease {
  tag_name: string;
  body: string | null;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
}

/** Changes only the version; comments and order stay. */
export function withVersion(text: string, version: string): string {
  const doc = parseDocument(text);
  doc.set("version", version);
  return doc.toString({ lineWidth: 0 });
}

export async function newerReleases(http: Http, source: string, current: string, token?: string, api = "https://api.github.com"): Promise<(GitHubRelease & { version: string })[]> {
  const res = await http(`${api}/repos/${source}/releases?per_page=100`, { headers: githubHeaders(token) });
  if (!res.ok) throw new DeployError(`Reading the versions of ${source} failed (HTTP ${res.status}).${res.status === 404 ? " If it is private, the secret QUARTERSTACK_TOKEN needs a token that may read it." : ""}`);
  return ((await res.json()) as GitHubRelease[])
    .filter((r) => !r.draft && !r.prerelease && /^v\d+\.\d+\.\d+$/.test(r.tag_name))
    .map((r) => ({ ...r, version: r.tag_name.slice(1) }))
    .filter((r) => compareVersions(r.version, current) > 0)
    .sort((a, b) => compareVersions(b.version, a.version));
}

/** A name in somebody else's notes must not notify that person from this repository. */
const quiet = (text: string) => text.replace(/@(?=[\w-])/g, "@\u200b");

/** qs update [--pull-request]: moves quarterstack.yaml to the newest version, in the file or as a pull request. */
export async function updateCommand(io: Io, args: string[], deps: DeployDeps): Promise<number> {
  try {
    const spec = loadSpec();
    const secrets = readSecrets(deps.env);
    if (spec.version === "edge") {
      io.out("version is edge: every deployment takes the newest build. There is nothing to update.");
      return 0;
    }
    const api = deps.env.GITHUB_API_URL ?? "https://api.github.com";
    const newer = await newerReleases(deps.http, spec.source, spec.version, secrets.QUARTERSTACK_TOKEN ?? secrets.GH_TOKEN, api);
    const newest = newer[0];
    if (!newest) {
      io.out(`${spec.version} is the newest version.`);
      return 0;
    }
    if (!args.includes("--pull-request")) {
      writeFileSync(SPEC_FILE, withVersion(readFileSync(SPEC_FILE, "utf8"), newest.version));
      io.out(`${SPEC_FILE}: ${spec.version} → ${newest.version}. Notes: ${newest.html_url}`);
      return 0;
    }

    const repo = deps.env.GITHUB_REPOSITORY;
    const token = secrets.GH_TOKEN;
    if (!repo || !token) throw new DeployError("--pull-request runs in GitHub Actions; it needs GITHUB_REPOSITORY and GH_TOKEN.");
    const gh = async (method: string, path: string, body?: unknown, allowed: number[] = []) => {
      const res = await deps.http(`${api}/repos/${repo}${path}`, { method, headers: { ...githubHeaders(token), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      if (!res.ok && !allowed.includes(res.status)) {
        const detail = ((await res.json().catch(() => ({}))) as { message?: string }).message ?? "";
        const hint = /not permitted to create or approve pull requests/i.test(detail) ? " Allow it under Settings, Actions, General: Allow GitHub Actions to create and approve pull requests." : "";
        throw new DeployError(`GitHub: ${method} ${path} failed (HTTP ${res.status}): ${detail}${hint}`);
      }
      return { status: res.status, body: (res.status === 204 ? null : await res.json()) as any };
    };
    const base = (await gh("GET", "")).body.default_branch as string;
    const head = (await gh("GET", `/git/ref/heads/${base}`)).body.object.sha as string;
    const file = (await gh("GET", `/contents/${SPEC_FILE}?ref=${base}`)).body as { sha: string; content: string };
    const text = Buffer.from(file.content, "base64").toString("utf8");
    if (parseSpec(text).version !== spec.version) throw new DeployError(`${SPEC_FILE} changed in the meantime; the next run looks again.`);

    // One branch, always rebuilt from the default branch: a newer version replaces the open pull request instead of adding one.
    const title = `Update Quarterstack to ${newest.version}`;
    const branch = await gh("GET", `/contents/${SPEC_FILE}?ref=${BRANCH}`, undefined, [404]);
    const open = (await gh("GET", `/pulls?state=open&head=${repo.split("/")[0]}:${BRANCH}`)).body as { number: number; html_url: string; title: string }[];
    if (open[0]?.title === title && branch.status === 200 && Buffer.from(branch.body.content, "base64").toString("utf8") === withVersion(text, newest.version)) {
      io.out(`Already proposed: ${open[0].html_url}`);
      return 0;
    }
    if (branch.status === 404) await gh("POST", "/git/refs", { ref: `refs/heads/${BRANCH}`, sha: head });
    else await gh("PATCH", `/git/refs/heads/${BRANCH}`, { sha: head, force: true });
    await gh("PUT", `/contents/${SPEC_FILE}`, { message: title, branch: BRANCH, sha: file.sha, content: Buffer.from(withVersion(text, newest.version)).toString("base64") });
    const notes = newer.map((r) => `## ${r.version}\n\n${quiet(r.body?.trim() || r.html_url)}`).join("\n\n");
    const body = `Merging this deploys ${newest.version} (now: ${spec.version}). To go back, set the old version in \`${SPEC_FILE}\` again.\n\n${notes}`.slice(0, 60_000);
    const pr = open[0] ? (await gh("PATCH", `/pulls/${open[0].number}`, { title, body })).body : (await gh("POST", "/pulls", { title, body, head: BRANCH, base })).body;
    io.out(`Proposed ${newest.version}: ${pr.html_url}`);
    return 0;
  } catch (err) {
    if (!(err instanceof DeployError || err instanceof SpecError)) throw err;
    io.err(err.message);
    if (deps.env.GITHUB_ACTIONS) io.out(`::error::${err.message.replace(/\r?\n/g, "%0A")}`);
    return 1;
  }
}
