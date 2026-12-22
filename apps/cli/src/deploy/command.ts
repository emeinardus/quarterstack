// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Io } from "../commands";
import { checkBackend, checkSite } from "./check";
import { DeployError, fetchRelease, localRelease, SERVERLESS_BUNDLE, WEB_BUNDLE, type Files, type Http } from "./release";
import { buildSite } from "./site";
import { apiUrl, backendEnv, checkEnv, parseSpec, readSecrets, SpecError, type FrontendSpec, type Spec } from "./spec";
import { deployVercel } from "./vercel";
import { openFtps } from "./webspace/ftps";
import { openSftp } from "./webspace/sftp";
import { uploadSite, type Webspace } from "./webspace/upload";

export const SPEC_FILE = "quarterdeck.yaml";

export interface DeployDeps {
  http: Http;
  env: NodeJS.ProcessEnv;
  wait?: (ms: number) => Promise<void>;
  openWebspace?: (spec: FrontendSpec, secrets: Record<string, string>) => Promise<Webspace>;
}

const need = (secrets: Record<string, string>, name: string, what: string) => {
  if (!secrets[name]) throw new DeployError(`The secret ${name} is missing (${what}).`);
  return secrets[name]!;
};

export async function openWebspace(spec: FrontendSpec, secrets: Record<string, string>): Promise<Webspace> {
  if (spec.type === "ftps") return openFtps({ ...spec, password: need(secrets, "FRONTEND_PASSWORD", "password of the FTP user") });
  if (spec.type !== "sftp") throw new Error(`no web space: ${spec.type}`);
  const privateKey = secrets.FRONTEND_SSH_KEY;
  return openSftp({ ...spec, privateKey, password: privateKey ? undefined : need(secrets, "FRONTEND_PASSWORD", "password of the SFTP user; or FRONTEND_SSH_KEY") });
}

export function loadSpec(file = SPEC_FILE): Spec {
  if (!existsSync(file)) throw new SpecError(`There is no ${file} here. qd setup creates a repository with one; docs: Your own deployment repository.`);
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

/** qd deploy: brings web app and backend to what quarterdeck.yaml says. Running it twice changes nothing more. */
export function deployCommand(io: Io, args: string[], deps: DeployDeps): Promise<number> {
  return guarded(io, deps.env, async () => {
    const i = args.indexOf("--release");
    const local = i >= 0 ? args[i + 1] : undefined;
    const only = args.includes("--web-only") ? "web" : args.includes("--backend-only") ? "backend" : null;
    const spec = loadSpec();
    const secrets = readSecrets(deps.env);
    const api = apiUrl(spec.backend.url);
    const release = local ? await localRelease(resolve(local)) : await fetchRelease(spec.source, spec.version, { http: deps.http, token: secrets.QUARTERDECK_TOKEN ?? secrets.GH_TOKEN, api: deps.env.GITHUB_API_URL });
    const { version } = release.info;
    io.out(`Quarterdeck ${version}${local ? ` from ${local}` : ` from ${spec.source}`}`);
    const todo: string[] = [];

    // The backend first: a new web app never meets an old backend, and nothing visible changes when this fails.
    if (only !== "web") {
      if (spec.backend.type === "vercel") {
        const env = backendEnv(spec, secrets);
        const result = await deployVercel(spec.backend, await release.bundle(SERVERLESS_BUNDLE), env, {
          http: deps.http,
          token: need(secrets, "VERCEL_TOKEN", "create one at https://vercel.com/account/tokens"),
          out: io.out,
          wait: deps.wait,
          check: (present) => {
            const problems = checkEnv(env, present);
            if (problems.length) throw new DeployError(["The backend is not fully configured, nothing was changed:", ...problems.map((p) => `  ${p}`)].join("\n"));
          },
        });
        todo.push(...result.notes);
        if (result.dns.length) {
          for (const r of result.dns) todo.push(`Create this DNS record at the provider of your domain: ${r.type}  ${r.name}  →  ${r.value}`);
          if (result.fallback) {
            await checkBackend(deps.http, `${result.fallback}/api`, version, deps.wait).catch((err: Error) => {
              if (!/HTTP 401/.test(err.message)) throw err;
              todo.push("The backend could not be checked yet: Vercel shows it only under your own domain. Run this again once the DNS record works.");
            });
          }
        } else await checkBackend(deps.http, api, version, deps.wait);
        io.out(`Backend: ${api} runs ${version}.`);
      } else {
        const meta = await deps.http(`${api}/v1/meta`).then((r) => (r.ok ? (r.json() as Promise<{ version?: string }>) : null)).catch(() => null);
        if (!meta?.version) todo.push(`The backend at ${api} does not answer.`);
        else if (meta.version !== version) todo.push(`The backend at ${api} runs ${meta.version}, the web app ${version}. Update the backend where it is hosted.`);
      }
    }

    if (only !== "backend") todo.push(...(await deployFrontend(io, spec, await release.bundle(WEB_BUNDLE), version, secrets, deps)));

    if (todo.length) io.out(["", "Still to do:", ...todo.map((t) => `  - ${t}`)].join("\n"));
    if (deps.env.GITHUB_ACTIONS) for (const t of todo) io.out(`::warning::${t}`);
    summary(deps.env, [`### Quarterdeck ${version}`, "", `- Web app: ${spec.frontend.url}`, `- Backend: ${api}`, ...(todo.length ? ["", "**Still to do**", "", ...todo.map((t) => `- ${t}`)] : [])].join("\n"));
    return 0;
  });
}

async function deployFrontend(io: Io, spec: Spec, web: Files, version: string, secrets: Record<string, string>, deps: DeployDeps): Promise<string[]> {
  const f = spec.frontend;
  const api = apiUrl(spec.backend.url);
  if (f.type === "external") return [];
  if (f.type === "folder" || f.type === "github-pages") {
    for (const [path, data] of Object.entries(buildSite(web, api, f.type))) {
      const file = join(f.path, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, data);
    }
    io.out(`Web app: written to ${f.path}/.`);
    return [];
  }
  const space = await (deps.openWebspace ?? openWebspace)(f, secrets);
  try {
    const r = await uploadSite(space, buildSite(web, api, "webspace"), version, f.replace);
    io.out(`Web app: ${r.uploaded} files uploaded, ${r.unchanged} unchanged, ${r.removed} old ones deleted.`);
  } finally {
    await space.close();
  }
  return checkSite(deps.http, f.url, api);
}

/** qd jobs: calls what a server that keeps running would do on its own (digest, held notifications, usage). */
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
