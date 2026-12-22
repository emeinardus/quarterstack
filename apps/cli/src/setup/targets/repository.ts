// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from "node:child_process";
import { blake2b } from "blakejs";
import nacl from "tweetnacl";
import { INSTANCE_KEYS, SECRET_KEYS } from "@quarterdeck/config";
import { openWebspace } from "../../deploy/command";
import { DeployError, githubHeaders, type Http } from "../../deploy/release";
import { repositoryFiles } from "../../deploy/repository-files";
import { defaultSource, DERIVED_KEYS, parseSpec, secretName, type FrontendSpec } from "../../deploy/spec";
import { newerReleases } from "../../deploy/update";
import { readHostKey } from "../../deploy/webspace/sftp";
import { readJson, SetupAbort, type BackendTarget, type Fetch, type PreparedTarget, type SetupContext } from "../types";

const GITHUB = "https://api.github.com";
const isInstanceKey = (key: string) => (INSTANCE_KEYS as readonly string[]).includes(key);

export interface RepositoryDeps {
  /** A token of the gh program or the environment, if there is one. */
  knownToken(): string | null;
  readHostKey: typeof readHostKey;
  openWebspace: typeof openWebspace;
}

function ghToken(): string | null {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  try {
    return execFileSync("gh", ["auth", "token"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    return null;
  }
}

/** Encrypts for GitHub the way it asks for: a libsodium sealed box only the repository can open. */
export function seal(publicKey: string, value: string): string {
  const to = Buffer.from(publicKey, "base64");
  const once = nacl.box.keyPair();
  const nonce = blake2b(Buffer.concat([once.publicKey, to]), undefined, 24);
  const box = nacl.box(Buffer.from(value, "utf8"), nonce, to, once.secretKey);
  return Buffer.concat([once.publicKey, box]).toString("base64");
}

/** deck.example.org → deck-api.example.org: next to the web app, so browsers keep the sign-in cookie. */
export function suggestApiUrl(webUrl: string): string {
  const labels = new URL(webUrl).hostname.split(".");
  return `https://${labels.length > 2 ? [`${labels[0]}-api`, ...labels.slice(1)].join(".") : `api.${labels.join(".")}`}`;
}

/**
 * A repository of one's own on GitHub that deploys the web app and the backend and proposes updates.
 * It contains no Quarterdeck code (see deploy/repository-files.ts).
 */
export function repositoryTarget(deps: RepositoryDeps): BackendTarget {
  return {
    id: "repository",
    label: "A GitHub repository of your own that deploys everything: web app to your web space, backend to Vercel, updates as pull requests",
    serverless: true,
    servesWebApp: false,
    keepsRunning: false,
    prepare: (ctx) => prepare(ctx, deps),
  };
}

export const repository = repositoryTarget({ knownToken: ghToken, readHostKey, openWebspace });

type Draft = { frontend: Omit<FrontendSpec, "url">; secrets: Record<string, string> };

async function prepare(ctx: SetupContext, deps: RepositoryDeps): Promise<PreparedTarget> {
  const { prompt } = ctx;
  const http = ctx.fetch as unknown as Http;

  // 1. GitHub
  let token = deps.knownToken();
  if (!token || !(await prompt.confirm("Use the GitHub account the gh program is signed in with?", true))) {
    prompt.out("Create a classic token with the scopes repo and workflow, valid for a day: https://github.com/settings/tokens/new?scopes=repo,workflow&description=Quarterdeck%20setup");
    prompt.out("It is used only now, to create the repository, and saved nowhere.");
    token = await prompt.secret("GitHub token");
  }
  const gh = (method: string, path: string, body?: unknown) =>
    ctx.fetch(`${GITHUB}${path}`, { method, headers: { ...githubHeaders(token!), "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const login = (await readJson(await gh("GET", "/user"), "Signing in to GitHub")).login as string;
  const name = await prompt.ask(`Name of the repository for your instance (${login}/...)`, "quarterdeck-instance");
  const repo = name.includes("/") ? name : `${login}/${name}`;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new SetupAbort("The name may contain letters, digits, - _ and .");

  const secrets: Record<string, string> = {};
  const found = await gh("GET", `/repos/${repo}`);
  let known: string[] = [];
  if (found.status !== 404) {
    await readJson(found, "Reading the repository");
    if ((await gh("GET", `/repos/${repo}/contents/quarterdeck.yaml`)).status === 404 && !(await prompt.confirm(`${repo} exists and does not belong to a Quarterdeck yet. Add the files there?`, false))) throw new SetupAbort("Nothing was changed.");
    known = ((await readJson(await gh("GET", `/repos/${repo}/actions/secrets?per_page=100`), "Reading the names of the secrets")).secrets as { name: string }[]).map((s) => s.name);
  }

  // 2. Which Quarterdeck
  const usualSource = defaultSource();
  const source = await prompt.ask("Where Quarterdeck comes from (your fork, if you changed the code)", usualSource);
  let readToken: string | undefined;
  if (!(await ctx.fetch(`${GITHUB}/repos/${source}`, { headers: githubHeaders() })).ok) {
    prompt.out(`${source} is private. The deployment needs a token that may read it: https://github.com/settings/personal-access-tokens/new (only this repository, permission Contents: read)`);
    readToken = await prompt.secret("Token for reading it");
    secrets.QUARTERDECK_TOKEN = readToken;
  }
  const version = (await newerReleases(http, source, "0.0.0", readToken).catch(abort))[0]?.version ?? "edge";
  prompt.out(version === "edge" ? "There is no numbered version yet, so this takes the newest build (edge)." : `Newest version: ${version}`);

  // 3. Web app
  const draft = await askFrontend(ctx, deps);
  Object.assign(secrets, draft.secrets);
  const isPublic = draft.frontend.type === "github-pages" && found.status === 404
    ? await prompt.confirm("GitHub Pages in a private repository needs a paid GitHub plan. Make this repository public? It shows addresses and settings, never passwords.", false)
    : false;

  // 4. Backend
  prompt.out("The backend goes to Vercel. Create a token at https://vercel.com/account/tokens");
  secrets.VERCEL_TOKEN = await prompt.secret("Vercel token");
  if (!secrets.VERCEL_TOKEN) throw new SetupAbort("A Vercel token is required.");
  const team = await prompt.ask("Vercel team ID (empty for your personal account)", "");
  const project = await prompt.ask("Vercel project name (created if it does not exist)", "quarterdeck");
  const region = await prompt.ask("Function region near your database (e.g. fra1, iad1; empty for Vercel's default)", "");

  return {
    hostsWebApp: true,
    callsJobs: true,
    suggestApiUrl,
    apply: async (values) => {
      const settings: Record<string, string> = {};
      for (const [key, value] of Object.entries(values)) {
        if (!value || DERIVED_KEYS.includes(key)) continue;
        if (SECRET_KEYS.has(key) || isInstanceKey(key)) {
          // Set up again: the old value cannot be read back, and a new one would make stored tokens unreadable.
          if (isInstanceKey(key) && known.includes(secretName(key))) delete values[key];
          else secrets[secretName(key)] = value;
        } else settings[key] = value;
      }
      const files = repositoryFiles({
        version,
        source,
        usualSource,
        frontend: { ...draft.frontend, url: values.QD_PUBLIC_URL! },
        backend: { type: "vercel", url: values.QD_API_URL!.replace(/\/api$/, ""), project, ...(team && { team }), ...(region && { region }) },
        settings,
      });
      try {
        parseSpec(files.at(-1)![1]);
      } catch (err) {
        throw new SetupAbort((err as Error).message);
      }

      if (found.status === 404) {
        const [owner, repoName] = repo.split("/") as [string, string];
        await readJson(
          await gh("POST", owner.toLowerCase() === login.toLowerCase() ? "/user/repos" : `/orgs/${owner}/repos`, { name: repoName, private: !isPublic, auto_init: true, description: "Runs my Quarterdeck" }),
          "Creating the repository",
        );
        prompt.out(`Created ${repo} (${isPublic ? "public" : "private"}).`);
      }
      const key = await readJson(await gh("GET", `/repos/${repo}/actions/secrets/public-key`), "Reading the key for secrets");
      for (const [secret, value] of Object.entries(secrets)) {
        await ok(await gh("PUT", `/repos/${repo}/actions/secrets/${secret}`, { encrypted_value: seal(key.key, value), key_id: key.key_id }), `Saving the secret ${secret}`);
      }
      prompt.out(`Saved ${Object.keys(secrets).length} secrets, encrypted for this repository.`);
      const lines: string[] = [];
      const allowed = await gh("PUT", `/repos/${repo}/actions/permissions/workflow`, { default_workflow_permissions: "read", can_approve_pull_request_reviews: true });
      if (!allowed.ok) lines.push(`For updates as pull requests, switch on "Allow GitHub Actions to create and approve pull requests": https://github.com/${repo}/settings/actions`);
      if (draft.frontend.type === "github-pages") {
        const pages = await gh("POST", `/repos/${repo}/pages`, { build_type: "workflow" });
        const domain = pages.ok || pages.status === 409 ? await gh("PUT", `/repos/${repo}/pages`, { build_type: "workflow", cname: new URL(values.QD_PUBLIC_URL!).hostname }) : pages;
        if (!domain.ok) lines.push(`Switch on Pages (source: GitHub Actions) and enter your domain: https://github.com/${repo}/settings/pages`);
      }
      for (const [path, content] of files) {
        const there = await gh("GET", `/repos/${repo}/contents/${path}`);
        const old = there.ok ? ((await there.json()) as { sha: string; content: string }) : null;
        if (old && Buffer.from(old.content, "base64").toString("utf8") === content) continue;
        await ok(await gh("PUT", `/repos/${repo}/contents/${path}`, { message: old ? `Update ${path}` : `Add ${path}`, content: Buffer.from(content).toString("base64"), ...(old && { sha: old.sha }) }), `Writing ${path}`);
      }
      return [
        "",
        `Your instance lives in https://github.com/${repo}`,
        `The first deployment runs now (about three minutes): https://github.com/${repo}/actions`,
        "Its page also names the DNS record your domain needs.",
        ...lines,
      ];
    },
  };
}

const abort = (err: unknown): never => {
  throw err instanceof DeployError ? new SetupAbort(err.message) : err;
};

async function ok(res: Awaited<ReturnType<Fetch>>, what: string) {
  if (!res.ok) await readJson(res, what);
}

async function askFrontend({ prompt }: SetupContext, deps: RepositoryDeps): Promise<Draft> {
  const type = await prompt.choose("Where should the web app go?", [
    { value: "sftp", label: "Web space or server with SFTP" },
    { value: "ftps", label: "Web space with encrypted FTP (FTPS, FTPES)" },
    { value: "github-pages", label: "GitHub Pages, under a domain of your own" },
    { value: "folder", label: "Somewhere else: the workflow writes a folder, you add the step that publishes it" },
  ]);
  if (type === "github-pages") return { frontend: { type } as Draft["frontend"], secrets: {} };
  if (type === "folder") return { frontend: { type, path: "site" } as Draft["frontend"], secrets: {} };

  const askPort = async (def: number) => {
    const n = Number(await prompt.ask("Port", String(def)));
    if (!Number.isInteger(n) || n < 1 || n > 65535) throw new SetupAbort("That is not a port.");
    return n;
  };
  for (;;) {
    const host = await prompt.ask("Server name, as your hosting company gives it");
    const port = await askPort(type === "sftp" ? 22 : 21);
    let hostKey: string | undefined;
    try {
      if (type === "sftp") {
        hostKey = await deps.readHostKey(host, port);
        prompt.out(`Key of the server: ${hostKey}`);
        if (!(await prompt.confirm("Trust this server? Later deployments stop when the key changes", true))) throw new SetupAbort("Nothing was changed.");
      }
      const user = await prompt.ask("User name");
      const password = await prompt.secret("Password");
      const login = { type, url: "https://unknown.invalid", host, port, user, path: ".", replace: false, ...(hostKey && { hostKey }) } as FrontendSpec;
      const root = await deps.openWebspace(login, { FRONTEND_PASSWORD: password });
      const names = await root.list().finally(() => root.close());
      if (names.length) prompt.out(`Found there: ${names.slice(0, 20).join(", ")}`);
      for (;;) {
        const path = await prompt.ask("Folder the address of the web app points to (document root)", names.includes("httpdocs") ? "httpdocs" : names.includes("public_html") ? "public_html" : ".");
        let there: string[];
        try {
          const space = await deps.openWebspace({ ...login, path } as FrontendSpec, { FRONTEND_PASSWORD: password });
          there = await space.list().finally(() => space.close());
        } catch (err) {
          if (!(err instanceof DeployError)) throw err;
          prompt.out(err.message);
          continue;
        }
        const replace = there.length > 0 && !there.includes(".quarterdeck.json");
        if (replace) {
          prompt.out(`This folder is not empty: ${there.slice(0, 20).join(", ")}`);
          if (!(await prompt.confirm("Use it anyway? Files with the same name, such as index.html, are replaced; others stay", false))) continue;
        }
        return { frontend: { type, host, ...(port !== (type === "sftp" ? 22 : 21) && { port }), user, path, ...(hostKey && { hostKey }), ...(replace && { replace }) } as Draft["frontend"], secrets: { FRONTEND_PASSWORD: password } };
      }
    } catch (err) {
      if (!(err instanceof DeployError)) throw err;
      prompt.out(`${err.message}\nPlease enter it again.`);
    }
  }
}
