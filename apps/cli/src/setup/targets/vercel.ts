// SPDX-License-Identifier: AGPL-3.0-only
import { INSTANCE_KEYS, SECRET_KEYS } from "@quarterdeck/config";
import { readJson, SetupAbort, type BackendTarget, type SetupContext } from "../types";

const API = "https://api.vercel.com";

export interface VercelState {
  token: string;
  teamId: string;
  project: string;
  repo: string;
  branch: string;
  region: string;
}

function q(teamId: string, extra = "") {
  const p = new URLSearchParams();
  if (teamId) p.set("teamId", teamId);
  const s = p.toString();
  return s || extra ? `?${[s, extra].filter(Boolean).join("&")}` : "";
}

/**
 * Vercel as backend host, through Vercel's REST API with the person's token. Creates or updates the
 * project (root directory deploy/vercel, a template; the application has no Vercel code), sets the
 * environment variables and starts a production deployment from the Git repository.
 */
export const vercel: BackendTarget = {
  id: "vercel",
  label: "Vercel (creates the project and deploys, needs a Vercel token)",
  serverless: true,
  servesWebApp: false,
  keepsRunning: false,
  async prepare({ prompt }) {
    prompt.out("Create a token at https://vercel.com/account/tokens");
    const token = await prompt.secret("Vercel token");
    if (!token) throw new SetupAbort("A Vercel token is required.");
    const teamId = await prompt.ask("Vercel team ID (empty for your personal account)", "");
    const project = await prompt.ask("Vercel project name", "quarterdeck-api");
    const repo = await prompt.ask("GitHub repository with the Quarterdeck code (owner/name)");
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new SetupAbort("The repository must look like owner/name.");
    const branch = await prompt.ask("Branch to deploy", "main");
    const region = await prompt.ask("Function region (e.g. fra1, iad1; empty for Vercel's default)", "");
    const s: VercelState = { token, teamId, project, repo, branch, region };
    return { apiUrl: `https://${project}.vercel.app/api`, apply: (values, ctx) => applyVercel(s, values, ctx) };
  },
};

export async function applyVercel(s: VercelState, values: Record<string, string>, { prompt, fetch }: SetupContext): Promise<string[]> {
  const headers = { authorization: `Bearer ${s.token}`, "content-type": "application/json" };
  const call = (method: string, path: string, body?: unknown) =>
    fetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });

  const settings = {
    framework: null,
    rootDirectory: "deploy/vercel",
    nodeVersion: "22.x",
    ...(s.region ? { serverlessFunctionRegion: s.region } : {}),
  };
  const existing = await call("GET", `/v9/projects/${encodeURIComponent(s.project)}${q(s.teamId)}`);
  let project: { id: string; link?: { repoId?: number } };
  if (existing.status === 404) {
    project = await readJson(
      await call("POST", `/v11/projects${q(s.teamId)}`, { name: s.project, ...settings, gitRepository: { type: "github", repo: s.repo } }),
      "Creating the Vercel project (is Vercel's GitHub app allowed to access the repository?)",
    );
    prompt.out(`Created Vercel project ${s.project}.`);
  } else {
    await readJson(existing, "Reading the Vercel project");
    project = await readJson(await call("PATCH", `/v9/projects/${encodeURIComponent(s.project)}${q(s.teamId)}`, settings), "Updating the Vercel project");
    prompt.out(`Updated Vercel project ${s.project}.`);
    // Set up again: the values cannot be read back, and new ones would make the stored tokens unreadable.
    const set = await readJson(await call("GET", `/v10/projects/${project.id}/env${q(s.teamId)}`), "Reading the environment variables");
    const production = new Set(((set.envs ?? []) as { key: string; target?: string | string[] }[]).filter((e) => [e.target ?? []].flat().includes("production")).map((e) => e.key));
    const kept = INSTANCE_KEYS.filter((k) => production.has(k) && k in values);
    for (const k of kept) delete values[k];
    if (kept.length) prompt.out(`Kept as they are on Vercel: ${kept.join(", ")}.`);
  }

  // Production only: a preview is built from code nobody reviewed yet and must not get the real database and keys.
  const env = Object.entries(values)
    .filter(([, v]) => v !== "")
    .map(([key, value]) => ({ key, value, type: SECRET_KEYS.has(key) ? "sensitive" : "encrypted", target: ["production"] }));
  await readJson(await call("POST", `/v10/projects/${project.id}/env${q(s.teamId, "upsert=true")}`, env), "Setting the environment variables");
  prompt.out(`Set ${env.length} environment variables (secrets as sensitive).`);

  const repoId = project.link?.repoId;
  if (!repoId) return [`Project ready. Connect the Git repository in Vercel and deploy ${s.branch}.`];
  const dep = await readJson(
    await call("POST", `/v13/deployments${q(s.teamId)}`, { name: s.project, project: project.id, target: "production", gitSource: { type: "github", repoId, ref: s.branch } }),
    "Starting the deployment",
  );
  return [`Deployment started: https://${dep.url ?? `${s.project}.vercel.app`}`, `API: https://${s.project}.vercel.app/api`];
}

