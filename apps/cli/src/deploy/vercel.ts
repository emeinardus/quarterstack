// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";
import { CONFIG_KEYS, SECRET_KEYS } from "@quarterdeck/config";
import { DeployError, type Files, type Http } from "./release";
import type { BackendSpec } from "./spec";

const API = "https://api.vercel.com";
type VercelSpec = Extract<BackendSpec, { type: "vercel" }>;

export interface DnsRecord {
  type: string;
  name: string;
  value: string;
}

export interface VercelResult {
  /** An address that works before the DNS record of one's own domain exists. */
  fallback?: string;
  /** Records to create at the domain's provider. */
  dns: DnsRecord[];
  notes: string[];
}

export interface VercelOptions {
  http: Http;
  token: string;
  out: (line: string) => void;
  wait?: (ms: number) => Promise<void>;
  /** Called with the names of the variables that exist already, before anything is changed. */
  check: (present: Set<string>) => void;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Puts the serverless bundle of a release on Vercel by uploading its files, so Vercel needs no access to any
 * repository. The project is created when it does not exist.
 */
export async function deployVercel(spec: VercelSpec, bundle: Files, env: Record<string, string>, { http, token, out, check, wait = sleep }: VercelOptions): Promise<VercelResult> {
  const url = (path: string) => {
    const u = new URL(path, API);
    if (spec.team) u.searchParams.set(spec.team.startsWith("team_") ? "teamId" : "slug", spec.team);
    return u.toString();
  };
  const call = (method: string, path: string, body?: unknown) =>
    http(url(path), { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = async (res: Response, what: string) => {
    if (res.ok) return (await res.json()) as any;
    const detail = ((await res.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message;
    const hint = res.status === 401 || res.status === 403 ? " Check VERCEL_TOKEN (still valid?) and backend.team." : "";
    throw new DeployError(`${what} failed (HTTP ${res.status})${detail ? `: ${detail}` : "."}${hint}`);
  };
  const name = encodeURIComponent(spec.project);

  // 1. What is there already?
  const found = await call("GET", `/v9/projects/${name}`);
  const existing = found.status === 404 ? null : await json(found, "Reading the Vercel project");
  const present = new Set<string>();
  if (existing) {
    const { envs = [] } = await json(await call("GET", `/v10/projects/${existing.id}/env`), "Reading the environment variables");
    for (const e of envs as { key: string; target?: string | string[] }[]) if ([e.target ?? []].flat().includes("production")) present.add(e.key);
  }
  check(present);

  // 2. Project and variables. A Git connection or root directory of an earlier setup would point to code that is not uploaded here.
  const settings = { framework: null, nodeVersion: "22.x", ...(spec.region && { serverlessFunctionRegion: spec.region }) };
  let project = existing;
  if (!project) {
    project = await json(await call("POST", "/v11/projects", { name: spec.project, ...settings }), "Creating the Vercel project");
    out(`Vercel: created the project ${spec.project}.`);
  } else {
    if (project.link) throw new DeployError(`The Vercel project ${spec.project} is connected to a Git repository and would also deploy on its own. Disconnect it (Project settings, Git) or choose another name in backend.project.`);
    await json(await call("PATCH", `/v9/projects/${project.id}`, { ...settings, rootDirectory: null }), "Updating the Vercel project");
  }
  const vars = Object.entries(env)
    .filter(([, v]) => v !== "")
    .map(([key, value]) => ({ key, value, type: SECRET_KEYS.has(key) ? "sensitive" : "encrypted", target: ["production"] }));
  await json(await call("POST", `/v10/projects/${project.id}/env?upsert=true`, vars), "Setting the environment variables");
  out(`Vercel: set ${vars.length} variables.`);
  const notes: string[] = [];
  const leftover = [...present].filter((k) => CONFIG_KEYS.includes(k) && !SECRET_KEYS.has(k) && !(k in env));
  if (leftover.length) notes.push(`Set on Vercel, but not in quarterdeck.yaml: ${leftover.join(", ")}. Delete them there if they are no longer wanted.`);

  // 3. The files
  const files: { file: string; sha: string; size: number }[] = [];
  for (const [file, data] of Object.entries(bundle)) {
    const sha = createHash("sha1").update(data).digest("hex");
    await json(
      await http(url("/v2/files"), {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/octet-stream", "x-vercel-digest": sha },
        body: data as Uint8Array<ArrayBuffer>,
      }),
      `Uploading ${file}`,
    );
    files.push({ file, sha, size: data.byteLength });
  }
  let dep = await json(await call("POST", "/v13/deployments?forceNew=1", { name: spec.project, project: project.id, target: "production", files, projectSettings: settings }), "Starting the deployment");
  out(`Vercel: deployment started${dep.inspectorUrl ? ` (${dep.inspectorUrl})` : ""}.`);

  // 4. Wait for it
  for (let i = 0; dep.readyState !== "READY"; i++) {
    if (["ERROR", "CANCELED", "BLOCKED"].includes(dep.readyState)) throw new DeployError(`Vercel could not build the backend: ${dep.errorMessage ?? dep.readyState}. Details: ${dep.inspectorUrl ?? "Vercel, Deployments"}. The version before keeps running.`);
    if (i >= 120) throw new DeployError(`Vercel has not finished after ten minutes. Details: ${dep.inspectorUrl ?? "Vercel, Deployments"}`);
    await wait(5_000);
    dep = await json(await call("GET", `/v13/deployments/${dep.id}`), "Reading the deployment");
  }
  const alias = ((dep.alias ?? []) as string[]).find((a) => a.endsWith(".vercel.app"));

  // 5. One's own domain
  const dns: DnsRecord[] = [];
  const domain = new URL(spec.url).hostname;
  if (!domain.endsWith(".vercel.app")) {
    const got = await call("GET", `/v9/projects/${project.id}/domains/${domain}`);
    const added = got.status === 404 ? await json(await call("POST", `/v10/projects/${project.id}/domains`, { name: domain }), `Adding the domain ${domain}`) : await json(got, "Reading the domain");
    if (added.verified === false) for (const v of (added.verification ?? []) as { type: string; domain: string; value: string }[]) dns.push({ type: v.type, name: v.domain, value: v.value });
    const config = await json(await call("GET", `/v6/domains/${domain}/config?projectIdOrName=${project.id}`), "Reading the DNS state");
    if (config.misconfigured) {
      const best = [...((config.recommendedCNAME ?? []) as { rank: number; value: string }[])].sort((a, b) => a.rank - b.rank)[0]?.value;
      dns.push({ type: "CNAME", name: domain, value: (best ?? "cname.vercel-dns.com").replace(/\.$/, "") });
    }
  }
  return { fallback: alias && `https://${alias}`, dns, notes };
}
