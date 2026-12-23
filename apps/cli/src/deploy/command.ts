// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Io } from "../commands";
import { need, type BackendResult } from "./adapter";
import { checkBackend, checkSite } from "./check";
import { DeployError, fetchRelease, localRelease, SERVERLESS_BUNDLE, WEB_BUNDLE, type Http } from "./release";
import { buildSite } from "./site";
import { apiUrl, backendEnv, backendOf, checkEnv, frontendOf, oneAddress, parseSpec, readSecrets, SpecError, type Spec } from "./spec";

export const SPEC_FILE = "quarterstack.yaml";

export interface DeployDeps {
  http: Http;
  env: NodeJS.ProcessEnv;
  wait?: (ms: number) => Promise<void>;
}

export function loadSpec(file = SPEC_FILE): Spec {
  if (!existsSync(file)) throw new SpecError(`There is no ${file} here. qs setup creates a repository with one; docs: Your own deployment repository.`);
  return parseSpec(readFileSync(file, "utf8"));
}

/** Failures people can do something about are printed without a stack trace. */
async function guarded(io: Io, env: NodeJS.ProcessEnv, run: () => Promise<number>): Promise<number> {
  try {
    return await run();
  } catch (err) {
    if (!(err instanceof DeployError || err instanceof SpecError)) throw err;
    io.err(err.message);
    if (env.GITHUB_ACTIONS) io.out(`::error::${err.message.replace(/%/g, "%25").replace(/\r?\n/g, "%0A")}`);
    summary(env, `### ❌ Not deployed\n\n${err.message}\n`);
    return 1;
  }
}

function summary(env: NodeJS.ProcessEnv, text: string) {
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

/** qs deploy: brings web app and backend to what quarterstack.yaml says. Running it twice changes nothing more. */
export function deployCommand(io: Io, args: string[], deps: DeployDeps): Promise<number> {
  return guarded(io, deps.env, async () => {
    const i = args.indexOf("--release");
    const local = i >= 0 ? args[i + 1] : undefined;
    const spec = loadSpec();
    const secrets = readSecrets(deps.env);
    const api = apiUrl(spec.backend.url);
    const together = oneAddress(spec);
    const only = args.includes("--web-only") ? "web" : args.includes("--backend-only") ? "backend" : null;
    if (only && together) throw new DeployError("Web app and backend are one here (frontend.type: backend) and are deployed together.");
    const release = local ? await localRelease(resolve(local)) : await fetchRelease(spec.source, spec.version, { http: deps.http, token: secrets.QUARTERSTACK_TOKEN ?? secrets.GH_TOKEN, api: deps.env.GITHUB_API_URL });
    const { version } = release.info;
    io.out(`Quarterstack ${version}${local ? ` from ${local}` : ` from ${spec.source}`}`);
    const todo: string[] = [];
    const shared = { release: release.info, secrets, http: deps.http, out: io.out, wait: deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))) };

    // The backend first: a new web app never meets an old backend, and nothing visible changes when this fails.
    if (only !== "web") {
      const place = backendOf(spec);
      if (place.deploy) {
        const env = backendEnv(spec, secrets);
        const result = await place.deploy({
          ...shared,
          spec: spec.backend,
          env,
          image: `ghcr.io/${spec.source.split("/")[0]!.toLowerCase()}/quarterstack:${spec.version}`,
          functionBundle: () => release.bundle(SERVERLESS_BUNDLE),
          site: together ? buildSite(await release.bundle(WEB_BUNDLE), "/api", "folder") : null,
          check: (present) => {
            const problems = checkEnv(env, present);
            if (problems.length) throw new DeployError(["The backend is not fully configured, nothing was changed:", ...problems.map((p) => `  ${p}`)].join("\n"));
          },
        });
        await confirmBackend(result, api, version, todo, deps);
        io.out(`Backend: ${version} runs.`);
      } else {
        const meta = await deps.http(`${api}/v1/meta`).then((r) => (r.ok ? (r.json() as Promise<{ version?: string }>) : null)).catch(() => null);
        if (!meta?.version) todo.push(`The backend at ${api} does not answer.`);
        else if (meta.version !== version) todo.push(`The backend at ${api} runs ${meta.version}, the web app ${version}. Update the backend where it is hosted.`);
      }
    }

    const front = frontendOf(spec);
    try {
      if (only !== "backend" && front.deploy) {
        await front.deploy(buildSite(await release.bundle(WEB_BUNDLE), api, front.kind), { ...shared, spec: spec.frontend });
        if (front.live) todo.push(...(await checkSite(deps.http, spec.frontend.url, api, front.kind)));
      }
    } finally {
      // Also when the web app failed: what the backend still needs is true anyway.
      if (todo.length) io.out(["", "Still to do:", ...todo.map((t) => `  - ${t}`)].join("\n"));
      if (deps.env.GITHUB_ACTIONS) for (const t of todo) io.out(`::warning::${t.replace(/\r?\n/g, "%0A")}`);
    }
    summary(deps.env, [`### Quarterstack ${version}`, "", `- Web app: ${spec.frontend.url}`, `- Backend: ${api}`, ...(todo.length ? ["", "**Still to do**", "", ...todo.map((t) => `- ${t}`)] : [])].join("\n"));
    return 0;
  });
}

/** The new backend has to answer before the web app follows. Where its address does not lead to it yet, that is a task, not an error. */
async function confirmBackend(result: BackendResult, api: string, version: string, todo: string[], deps: DeployDeps) {
  const { dns = [], notes = [], fallback, seen } = result;
  if (seen) {
    const reachable = await checkBackend(deps.http, api, version, deps.wait, 6).then(() => true, () => false);
    if (!reachable) todo.push(...notes, `${api} does not lead to the new backend yet, although it runs.`);
    return;
  }
  todo.push(...notes);
  if (!dns.length) return checkBackend(deps.http, api, version, deps.wait);
  for (const r of dns) todo.push(`Create this DNS record at the provider of your domain: ${r.type}  ${r.name}  →  ${r.value}`);
  if (!fallback) return;
  await checkBackend(deps.http, `${fallback}/api`, version, deps.wait).catch((err: Error) => {
    if (!/HTTP 401/.test(err.message)) throw err;
    todo.push("The backend could not be checked yet: it is shown only under your own domain. Run this again once the DNS record works.");
  });
}

/** qs jobs: calls what a server that keeps running would do on its own (digest, held notifications, usage). */
export function jobsCommand(io: Io, deps: DeployDeps): Promise<number> {
  return guarded(io, deps.env, async () => {
    const api = apiUrl(loadSpec().backend.url);
    const secret = need(readSecrets(deps.env), "CRON_SECRET", "the same value the backend has");
    let failed = 0;
    for (const job of ["digest", "usage"]) {
      const res = await deps.http(`${api}/v1/internal/${job}/run`, { method: "POST", headers: { authorization: `Bearer ${secret}` } }).catch((err: Error) => err);
      const ok = !(res instanceof Error) && res.ok;
      if (!ok) failed++;
      io.out(`${ok ? "✓" : "✗"} ${job}${ok ? "" : `: ${res instanceof Error ? res.message : `HTTP ${res.status}`}`}`);
    }
    return failed ? 1 : 0;
  });
}
