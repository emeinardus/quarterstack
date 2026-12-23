// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { unzipSync } from "fflate";

export type Http = typeof globalThis.fetch;
export type Files = Record<string, Uint8Array>;

export const WEB_BUNDLE = "quarterstack-web.zip";
export const SERVERLESS_BUNDLE = "quarterstack-serverless.zip";

export class DeployError extends Error {}

export interface ReleaseInfo {
  version: string;
  commit: string;
}

/** A published version: its files, checked against SHA256SUMS of the same release. */
export interface Release {
  info: ReleaseInfo;
  /** Unpacks one of the bundles. */
  bundle(name: string): Promise<Files>;
}

export interface GitHubAccess {
  http: Http;
  token?: string;
  /** Another address for GitHub Enterprise Server; GitHub Actions sets GITHUB_API_URL. */
  api?: string;
}

export const sha256 = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");

export function githubHeaders(token?: string, accept = "application/vnd.github+json"): Record<string, string> {
  return { accept, "user-agent": "quarterstack", "x-github-api-version": "2022-11-28", ...(token && { authorization: `Bearer ${token}` }) };
}

export const tagOf = (version: string) => (version === "edge" ? "edge" : `v${version}`);

function open(read: (name: string) => Promise<Uint8Array>): Promise<Release> {
  const text = async (name: string) => new TextDecoder().decode(await read(name));
  return (async () => {
    const sums = new Map((await text("SHA256SUMS")).split("\n").filter(Boolean).map((l) => l.trim().split(/\s+\*?/).reverse() as [string, string]));
    const checked = async (name: string) => {
      const data = await read(name);
      if (sums.get(name) !== sha256(data)) throw new DeployError(`${name} does not match its checksum. If this version was published a moment ago, try again in a minute.`);
      return data;
    };
    return {
      info: JSON.parse(new TextDecoder().decode(await checked("release.json"))) as ReleaseInfo,
      bundle: async (name) => {
        const files = unzipSync(await checked(name));
        for (const path of Object.keys(files)) {
          if (path.endsWith("/")) delete files[path];
          else if (path.startsWith("/") || path.split("/").includes("..")) throw new DeployError(`${name} contains the unexpected path ${path}`);
        }
        return files;
      },
    };
  })();
}

export async function fetchRelease(source: string, version: string, { http, token, api = "https://api.github.com" }: GitHubAccess): Promise<Release> {
  const tag = tagOf(version);
  const res = await http(`${api}/repos/${source}/releases/tags/${tag}`, { headers: githubHeaders(token) });
  if (res.status === 401) throw new DeployError("GitHub does not accept the token in QUARTERSTACK_TOKEN. It may have expired; create a new one and save it under the same name.");
  if (res.status === 404) {
    throw new DeployError(`Version ${version} was not found in ${source}. If that repository is private, the secret QUARTERSTACK_TOKEN needs a token that may read it.`);
  }
  if (!res.ok) throw new DeployError(`Reading the release ${tag} of ${source} failed (HTTP ${res.status}).`);
  const { assets } = (await res.json()) as { assets: { name: string; url: string }[] };
  return open(async (name) => {
    const asset = assets.find((a) => a.name === name);
    if (!asset) throw new DeployError(`Version ${version} of ${source} has no ${name}.`);
    const file = await http(asset.url, { headers: githubHeaders(token, "application/octet-stream") });
    if (!file.ok) throw new DeployError(`Downloading ${name} failed (HTTP ${file.status}).`);
    return new Uint8Array(await file.arrayBuffer());
  });
}

/** A release built on this machine with `pnpm bundle:release`, for people who change the code. */
export const localRelease = (dir: string) => open(async (name) => new Uint8Array(readFileSync(join(dir, name))));

/** Compares x.y.z numerically; a version with a suffix comes before the one without. */
export function compareVersions(a: string, b: string): number {
  const [an, ap] = split(a);
  const [bn, bp] = split(b);
  for (let i = 0; i < 3; i++) if (an[i] !== bn[i]) return an[i]! - bn[i]!;
  if (ap === bp) return 0;
  if (!ap) return 1;
  if (!bp) return -1;
  return ap.localeCompare(bp, "en", { numeric: true });
}

function split(v: string): [number[], string] {
  const i = v.indexOf("-");
  return [(i < 0 ? v : v.slice(0, i)).split(".").map(Number), i < 0 ? "" : v.slice(i + 1)];
}
