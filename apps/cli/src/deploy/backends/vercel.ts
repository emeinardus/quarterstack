// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";
import { CONFIG_KEYS, SECRET_KEYS } from "@quarterstack/config";
import { z } from "zod";
import { t } from "../../setup/i18n";
import { backend, need, type Answers, type AskContext, type BackendContext, type BackendResult, type DnsRecord } from "../adapter";
import { DeployError, type Files } from "../release";
import { SECURITY_HEADERS } from "../site";

const API = "https://api.vercel.com";

const fields = { project: z.string().min(1), team: z.string().optional(), region: z.string().optional() };

const REGIONS: [string, string][] = [
  ["fra1", "Frankfurt"], ["cdg1", "Paris"], ["lhr1", "London"], ["dub1", "Dublin"], ["arn1", "Stockholm"], ["iad1", "Washington, D.C."], ["cle1", "Cleveland"], ["sfo1", "San Francisco"], ["pdx1", "Portland"],
  ["gru1", "São Paulo"], ["sin1", "Singapore"], ["hnd1", "Tokyo"], ["bom1", "Mumbai"], ["syd1", "Sydney"],
];

export const vercel = backend({
  type: "vercel",
  label: () => "Vercel",
  hint: () => t("No server of your own needed. Claude reviews do not work there, and the daily digest comes up to an hour late.", "Kein eigener Server nötig. Claude-Reviews gehen dort nicht, und der Tagesüberblick kommt bis zu einer Stunde später."),
  fields,
  servesWebApp: true,
  keepsRunning: () => false,
  deploy: deployVercel,
  ask: askVercel,
});

type Account = { id: string; name: string };

async function askVercel({ iv, fetch }: AskContext): Promise<Answers> {
  const get = (token: string, path: string) => fetch(`${API}${path}`, { headers: { authorization: `Bearer ${token}` } });
  let accounts: Account[] = [];
  const token = await iv.secret({
    id: "vercel.token",
    help: t("Quarterstack signs in to Vercel with a token. Create one, with access to your account (Full Account): https://vercel.com/account/tokens", "Quarterstack meldet sich bei Vercel mit einem Token an. Lege eins an, mit Zugriff auf dein Konto (Full Account): https://vercel.com/account/tokens"),
    q: t("Vercel token", "Token von Vercel"),
    check: async (v) => {
      const found = await iv.once("vercel.accounts", v, async (): Promise<Account[] | null> => {
        const [user, teams] = await Promise.all([get(v, "/v2/user"), get(v, "/v2/teams?limit=100")]);
        if (!user.ok && !teams.ok) return null;
        const u = user.ok ? ((await user.json()) as { user: { username: string; version?: string } }).user : null;
        const list = teams.ok ? ((await teams.json()) as { teams: { id: string; name: string }[] }).teams : [];
        // Newer accounts have no place of their own next to their teams.
        return [...(u && u.version !== "northstar" ? [{ id: "", name: t(`${u.username} (personal account)`, `${u.username} (persönliches Konto)`) }] : []), ...list.map((x) => ({ id: x.id, name: x.name }))];
      }, (a) => !!a?.length);
      accounts = found ?? [];
      return found ? (found.length ? null : t("This token sees no Vercel account.", "Dieses Token sieht kein Vercel-Konto.")) : t("Vercel does not accept this token.", "Vercel nimmt dieses Token nicht an.");
    },
  });
  const team = accounts.length > 1 ? await iv.choose({ id: "vercel.team", q: t("In which Vercel account?", "In welchem Vercel-Konto?"), options: accounts.map((a) => ({ value: a.id, label: a.name })) }) : accounts[0]!.id;
  const account = accounts.find((a) => a.id === team)!.name;
  const scope = team ? `?teamId=${team}` : "";
  const project = await iv.ask({
    id: "vercel.project",
    help: t("Vercel keeps things in projects. This one is created for you.", "Vercel ordnet alles in Projekten. Dieses wird für dich angelegt."),
    q: t("Name of the Vercel project", "Name des Vercel-Projekts"),
    def: "quarterstack",
    clean: (v) => v.toLowerCase(),
    check: async (v) => {
      if (!/^[a-z0-9][a-z0-9._-]{0,99}$/.test(v)) return t("Only lower-case letters, digits, - _ and .", "Nur Kleinbuchstaben, Ziffern, - _ und .");
      const state = await iv.once(`vercel.project.${v}`, [team], async () => {
        const res = await get(token, `/v9/projects/${v}${scope}`);
        return res.ok ? (((await res.json()) as { link?: unknown }).link ? "git" : "there") : res.status === 404 ? "free" : `HTTP ${res.status}`;
      }, (x) => x === "free" || x === "there");
      if (state === "git") return t(`${v} exists already and is connected to a Git repository, so it belongs to something else. Please choose another name.`, `${v} gibt es schon, und es ist mit einem Git-Repository verbunden, gehört also zu etwas anderem. Bitte einen anderen Namen nehmen.`);
      return state === "free" || state === "there" ? null : t(`Vercel did not answer as expected (${state}).`, `Vercel hat unerwartet geantwortet (${state}).`);
    },
  });
  if ((await iv.once(`vercel.project.${project}`, [team], () => "free")) === "there") iv.info(t(`Note: the project ${project} exists already. Its content is replaced.`, `Hinweis: Das Projekt ${project} gibt es schon. Sein Inhalt wird ersetzt.`));
  const region = await iv.choose({
    id: "vercel.region",
    q: t("Where should it run? Best close to your database.", "Wo soll es laufen? Am besten nah an deiner Datenbank."),
    options: REGIONS.map(([value, label]) => ({ value, label })),
    def: "fra1",
  });
  return { fields: { project, ...(team && { team }), region }, secrets: { VERCEL_TOKEN: token }, summary: `Vercel, ${account}, ${t("project", "Projekt")} ${project}, ${REGIONS.find(([r]) => r === region)![1]}` };
}

/** With the web app: its files are static, everything of the API goes to the function. */
function withSite(bundle: Files, site: Files): Files {
  const config = JSON.parse(new TextDecoder().decode(bundle["vercel.json"]!)) as Record<string, unknown>;
  const cache = (source: string, value: string) => ({ source, headers: [{ key: "Cache-Control", value }] });
  config.rewrites = [
    { source: "/(api|healthz|readyz)", destination: "/api" },
    { source: "/api/(.*)", destination: "/api" },
    { source: "/(.*)", destination: "/index.html" },
  ];
  config.headers = [
    { source: "/((?!api/).*)", headers: SECURITY_HEADERS.map(([key, value]) => ({ key, value })) },
    cache("/config.json", "no-store"),
    cache("/sw.js", "no-cache"),
    cache("/assets/(.*)", "public, max-age=31536000, immutable"),
  ];
  return { ...bundle, "vercel.json": new TextEncoder().encode(JSON.stringify(config, null, 2)), ...Object.fromEntries(Object.entries(site).map(([k, v]) => [`public/${k}`, v])) };
}

/**
 * Puts the function bundle of a release on Vercel by uploading its files, so Vercel needs no access to any
 * repository. The project is created when it does not exist.
 */
async function deployVercel({ spec, env, secrets, http, out, check, wait, functionBundle, site }: BackendContext<typeof fields>): Promise<BackendResult> {
  const token = need(secrets, "VERCEL_TOKEN", "create one at https://vercel.com/account/tokens");
  const plain = await functionBundle();
  const bundle = site ? withSite(plain, site) : plain;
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
    project = await json(await call("POST", "/v11/projects", { name: spec.project, framework: null }), "Creating the Vercel project");
    out(`Vercel: created the project ${spec.project}.`);
  } else if (project.link) {
    throw new DeployError(`The Vercel project ${spec.project} is connected to a Git repository and would also deploy on its own. Disconnect it (Project settings, Git) or choose another name in backend.project.`);
  }
  // The address of the project itself is public like any website; only the addresses of single deployments ask for a Vercel login.
  await json(await call("PATCH", `/v9/projects/${project.id}`, { ...settings, rootDirectory: null, ssoProtection: { deploymentType: "prod_deployment_urls_and_all_previews" } }), "Updating the Vercel project");
  const vars = Object.entries(env)
    .filter(([, v]) => v !== "")
    .map(([key, value]) => ({ key, value, type: SECRET_KEYS.has(key) ? "sensitive" : "encrypted", target: ["production"] }));
  await json(await call("POST", `/v10/projects/${project.id}/env?upsert=true`, vars), "Setting the environment variables");
  out(`Vercel: set ${vars.length} variables.`);
  const notes: string[] = [];
  const leftover = [...present].filter((k) => CONFIG_KEYS.includes(k) && !SECRET_KEYS.has(k) && !(k in env));
  if (leftover.length) notes.push(`Set on Vercel, but not in quarterstack.yaml: ${leftover.join(", ")}. Delete them there if they are no longer wanted.`);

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
  let dep = await json(await call("POST", "/v13/deployments?forceNew=1&skipAutoDetectionConfirmation=1", { name: spec.project, project: project.id, target: "production", files, projectSettings: settings }), "Starting the deployment");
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
  {
    const got = await call("GET", `/v9/projects/${project.id}/domains/${domain}`);
    const added = got.status === 404 ? await json(await call("POST", `/v10/projects/${project.id}/domains`, { name: domain }), `Adding the domain ${domain}`) : await json(got, "Reading the domain");
    if (added.verified === false) for (const v of (added.verification ?? []) as { type: string; domain: string; value: string }[]) dns.push({ type: v.type, name: v.domain, value: v.value });
    const config = domain.endsWith(".vercel.app") ? { misconfigured: false } : await json(await call("GET", `/v6/domains/${domain}/config?projectIdOrName=${project.id}`), "Reading the DNS state");
    if (config.misconfigured) {
      const best = [...((config.recommendedCNAME ?? []) as { rank: number; value: string }[])].sort((a, b) => a.rank - b.rank)[0]?.value;
      dns.push({ type: "CNAME", name: domain, value: (best ?? "cname.vercel-dns.com").replace(/\.$/, "") });
    }
  }
  return { fallback: alias && `https://${alias}`, dns, notes };
}
