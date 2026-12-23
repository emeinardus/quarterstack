// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync, spawnSync } from "node:child_process";
import { blake2b } from "blakejs";
import nacl from "tweetnacl";
import { INSTANCE_KEYS, SECRET_KEYS } from "@quarterstack/config";
import { githubHeaders } from "../deploy/release";
import type { RepositorySpec } from "../deploy/repository-files";
import { repositoryFiles } from "../deploy/repository-files";
import { defaultSource, DERIVED_KEYS, secretName, SpecError } from "../deploy/spec";
import { t } from "./i18n";
import type { Interview } from "./interview";
import { readJson, SetupAbort, type Fetch } from "./types";

const GITHUB = "https://api.github.com";
const NEEDED = ["repo", "workflow"];
const isInstanceKey = (key: string) => (INSTANCE_KEYS as readonly string[]).includes(key);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The gh program, if it is installed. */
export interface GhProgram {
  token(): string | null;
  /** Asks GitHub in the browser for more rights. False when that did not work. */
  addRights(iv: Interview, rights: string[]): boolean;
}

export const ghProgram: GhProgram = {
  token() {
    if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
    try {
      return execFileSync("gh", ["auth", "token"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
    } catch {
      return null;
    }
  },
  addRights: (iv, rights) => iv.io.suspend(() => spawnSync("gh", ["auth", "refresh", "-h", "github.com", "-s", rights.join(",")], { stdio: "inherit" }).status === 0),
};

/** Encrypts for GitHub the way it asks for: a libsodium sealed box only the repository can open. */
export function seal(publicKey: string, value: string): string {
  const to = Buffer.from(publicKey, "base64");
  const once = nacl.box.keyPair();
  const nonce = blake2b(Buffer.concat([once.publicKey, to]), undefined, 24);
  const box = nacl.box(Buffer.from(value, "utf8"), nonce, to, once.secretKey);
  return Buffer.concat([once.publicKey, box]).toString("base64");
}

export interface RepositoryAnswer {
  token: string;
  login: string;
  /** owner/name */
  repo: string;
  exists: boolean;
  /** An instance with data runs there, whose own keys have to stay. */
  keepKeys: boolean;
  source: string;
  /** Lets the repository read a private source. */
  readToken?: string;
}

const github = (fetch: Fetch, token: string) => (method: string, path: string, body?: unknown) =>
  fetch(`${GITHUB}${path}`, { method, headers: { ...githubHeaders(token), "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

interface Account {
  login: string;
  /** Rights that are missing; null when the kind of token does not tell. */
  missing: string[];
}

export async function askRepository(iv: Interview, fetch: Fetch, gh: GhProgram, sourceOption?: string): Promise<RepositoryAnswer> {
  const account = async (token: string): Promise<Account | null> => {
    const res = await github(fetch, token)("GET", "/user");
    if (!res.ok) return null;
    const scopes = res.headers.get("x-oauth-scopes");
    return { login: ((await res.json()) as { login: string }).login, missing: scopes ? NEEDED.filter((r) => !scopes.split(/,\s*/).includes(r)) : [] };
  };

  // 1. An account that may do what is needed. Found out now, not after the last question.
  let token = "";
  let who: Account | null = null;
  const fromGh = gh.token();
  if (fromGh) {
    const known = await iv.once("gh.account", fromGh, () => account(fromGh), (a) => !!a);
    if (known && (await iv.confirm({ id: "gh.use", q: t(`Use your GitHub account ${known.login}?`, `Deinen GitHub-Account ${known.login} verwenden?`), def: true }))) {
      [token, who] = [fromGh, known];
      if (known.missing.length) {
        const again = await iv.confirm({
          id: "gh.rights",
          help: t(`One right is still missing: ${known.missing.join(", ")}. With it Quarterstack can create the workflows that deploy it.\nThe gh program now asks GitHub for it; confirm it in the browser.`, `Ein Recht fehlt noch: ${known.missing.join(", ")}. Damit kann Quarterstack die Workflows anlegen, die es veröffentlichen.\nDas Programm gh fragt GitHub jetzt danach; bestätige es im Browser.`),
          q: t("Continue?", "Weiter?"),
          def: true,
        });
        who = again ? await iv.once("gh.refreshed", known.missing, async () => {
          const ok = gh.addRights(iv, known.missing);
          const fresh = gh.token();
          const now = ok && fresh ? await account(fresh) : null;
          return now && !now.missing.length ? now : null;
        }, (a) => !!a) : null;
        if (who) token = gh.token()!;
        else iv.info(t("That did not work. You can use a token instead.", "Das hat nicht geklappt. Du kannst stattdessen ein Token verwenden."));
      }
    }
  }
  if (!who) {
    token = await iv.secret({
      id: "gh.token",
      help: t("Create a token (the rights are preselected, one day is enough). It is used only now and saved nowhere:", "Lege ein Token an (die Rechte sind vorausgewählt, ein Tag genügt). Es wird nur jetzt benutzt und nirgends gespeichert:") + "\nhttps://github.com/settings/tokens/new?scopes=repo,workflow&description=Quarterstack%20setup",
      q: t("GitHub token", "Token von GitHub"),
      check: async (v) => {
        const a = await iv.once("gh.tokenaccount", v, () => account(v), (x) => !!x && !x.missing.length);
        if (!a) return t("GitHub does not accept this token.", "GitHub nimmt dieses Token nicht an.");
        return a.missing.length ? t(`This token lacks the right ${a.missing.join(", ")}.`, `Diesem Token fehlt das Recht ${a.missing.join(", ")}.`) : null;
      },
    });
    who = (await iv.once("gh.tokenaccount", token, () => account(token)))!;
  }
  const { login } = who;
  const call = github(fetch, token);

  // 2. The repository
  let repo: string;
  let state: "free" | "instance" | "other";
  let keepKeys = false;
  for (;;) {
    const name = await iv.ask({
      id: "gh.repo",
      help: t("A new, private repository is created for your instance. It contains no program code, only which version runs where.", "Für deine Instanz wird ein neues, privates Repository angelegt. Es enthält keinen Programmcode, nur welche Version wo läuft."),
      q: t("Name of the repository", "Name des Repositorys"),
      def: "quarterstack-instance",
      check: (v) => (/^([\w.-]+\/)?[\w.-]+$/.test(v) ? null : t("Letters, digits, - _ and . are allowed.", "Erlaubt sind Buchstaben, Ziffern, - _ und .")),
    });
    repo = name.includes("/") ? name : `${login}/${name}`;
    state = await iv.once("gh.repostate", repo, async () => {
      const found = await call("GET", `/repos/${repo}`);
      if (found.status === 404) return "free" as const;
      await readJson(found, t("Looking at the repository", "Repository ansehen"));
      return (await call("GET", `/repos/${repo}/contents/quarterstack.yaml`)).ok ? ("instance" as const) : ("other" as const);
    }, (s) => s === "free");
    if (state === "free") break;
    const what = await iv.choose({
      id: "gh.existing",
      help: state === "instance" ? t(`${repo} exists already and belongs to a Quarterstack.`, `${repo} gibt es schon, und es gehört zu einem Quarterstack.`) : t(`${repo} exists already.`, `${repo} gibt es schon.`),
      q: t("What should happen with it?", "Was soll damit passieren?"),
      options: [
        ...(state === "instance"
          ? [{ value: "keep", label: t("Change its settings", "Seine Einstellungen ändern"), hint: t("It runs and has data. The keys stay as they are.", "Es läuft und hat Daten. Die Schlüssel bleiben, wie sie sind.") }]
          : []),
        { value: "fresh", label: state === "instance" ? t("Start over", "Neu anfangen") : t("Use it anyway", "Trotzdem verwenden"), hint: state === "instance" ? t("It never ran, or its data is not needed any more. New keys are created.", "Es lief noch nie, oder die Daten werden nicht mehr gebraucht. Es bekommt neue Schlüssel.") : t("The files of the instance are added to it.", "Die Dateien der Instanz kommen dazu.") },
        { value: "name", label: t("Take another name", "Einen anderen Namen nehmen") },
      ],
    });
    if (what === "name") {
      iv.forget("gh.repo", "gh.existing");
      continue;
    }
    keepKeys = what === "keep";
    break;
  }

  // 3. While Quarterstack itself is private, the repository needs a key of its own to read it.
  const source = sourceOption ?? defaultSource();
  const open = await iv.once("gh.source", source, async () => (await fetch(`${GITHUB}/repos/${source}`, { headers: githubHeaders() })).ok);
  let readToken: string | undefined;
  if (!open) {
    readToken = await iv.secret({
      id: "gh.readtoken",
      help: t(
        `${source} is private. Your repository therefore needs a token of its own that may only read there:\n  1. Open https://github.com/settings/personal-access-tokens/new\n  2. Repository access: "Only select repositories", ${source}\n  3. Permissions: "Contents", read-only`,
        `${source} ist privat. Dein Repository braucht deshalb ein eigenes Token, das dort nur lesen darf:\n  1. Öffne https://github.com/settings/personal-access-tokens/new\n  2. Repository access: „Only select repositories“, ${source}\n  3. Permissions: „Contents“, Read-only`,
      ),
      q: t(`Token that may read ${source}`, `Token, das ${source} lesen darf`),
      check: async (v) => ((await iv.once("gh.canread", [source, v], async () => (await fetch(`${GITHUB}/repos/${source}/releases?per_page=1`, { headers: githubHeaders(v) })).ok, (ok) => ok)) ? null : t(`This token cannot read ${source}. Check steps 2 and 3.`, `Dieses Token kann ${source} nicht lesen. Prüfe Schritt 2 und 3.`)),
    });
  }
  return { token, login, repo, exists: state !== "free", keepKeys, source, ...(readToken && { readToken }) };
}

export interface PublishInput {
  answer: RepositoryAnswer;
  version: string;
  isPublic: boolean;
  frontend: RepositorySpec["frontend"];
  backend: RepositorySpec["backend"];
  /** The configuration. The instance's own keys are left out of the repository's secrets when these have to stay. */
  values: Record<string, string>;
  /** Secrets of the places. */
  secrets: Record<string, string>;
  files: Record<string, string>;
}

/** Creates or updates the repository. Can be repeated: what is there already is kept or replaced. Its last step starts the deployment. */
export async function publish(iv: Interview, fetch: Fetch, input: PublishInput): Promise<void> {
  const { answer, values, frontend } = input;
  const { repo, login } = answer;
  const call = github(fetch, answer.token);
  const ok = async (res: Awaited<ReturnType<Fetch>>, what: string) => {
    if (!res.ok) await readJson(res, what);
  };
  const secrets: Record<string, string> = { ...input.secrets, ...(answer.readToken && { QUARTERSTACK_TOKEN: answer.readToken }) };
  const settings: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (!value || DERIVED_KEYS.includes(key)) continue;
    if (SECRET_KEYS.has(key) || isInstanceKey(key)) secrets[secretName(key)] = value;
    else settings[key] = value;
  }
  let files: [string, string][];
  try {
    files = repositoryFiles({ version: input.version, source: answer.source, usualSource: defaultSource(), frontend, backend: input.backend, settings, extra: input.files });
  } catch (err) {
    throw err instanceof SpecError ? new SetupAbort(err.message) : err;
  }

  if ((await call("GET", `/repos/${repo}`)).status === 404) {
    const [owner, name] = repo.split("/") as [string, string];
    await readJson(
      await call("POST", owner.toLowerCase() === login.toLowerCase() ? "/user/repos" : `/orgs/${owner}/repos`, { name, private: !input.isPublic, auto_init: true, description: "Runs my Quarterstack" }),
      t("Creating the repository", "Repository anlegen"),
    );
    iv.io.out(t(`✓ Created ${repo} (${input.isPublic ? "public" : "private"}).`, `✓ ${repo} angelegt (${input.isPublic ? "öffentlich" : "privat"}).`));
  }
  const key = await readJson(await call("GET", `/repos/${repo}/actions/secrets/public-key`), t("Preparing the secrets", "Secrets vorbereiten"));
  if (answer.keepKeys) {
    const there = ((await readJson(await call("GET", `/repos/${repo}/actions/secrets?per_page=100`), t("Reading the names of the secrets", "Namen der Secrets lesen"))).secrets as { name: string }[]).map((s) => s.name);
    for (const k of INSTANCE_KEYS) if (there.includes(secretName(k))) delete secrets[secretName(k)];
  }
  for (const [name, value] of Object.entries(secrets)) {
    await ok(await call("PUT", `/repos/${repo}/actions/secrets/${name}`, { encrypted_value: seal(key.key, value), key_id: key.key_id }), t(`Saving the secret ${name}`, `Secret ${name} speichern`));
  }
  iv.io.out(t(`✓ Saved ${Object.keys(secrets).length} secrets, encrypted for this repository.`, `✓ ${Object.keys(secrets).length} Secrets gespeichert, verschlüsselt für dieses Repository.`));

  if (!(await call("PUT", `/repos/${repo}/actions/permissions/workflow`, { default_workflow_permissions: "read", can_approve_pull_request_reviews: true })).ok) {
    iv.io.out(t(`! For updates as pull requests, switch on "Allow GitHub Actions to create and approve pull requests": https://github.com/${repo}/settings/actions`, `! Für Updates als Pull Request schalte „Allow GitHub Actions to create and approve pull requests“ ein: https://github.com/${repo}/settings/actions`));
  }
  if (frontend.type === "github-pages") {
    const made = await call("POST", `/repos/${repo}/pages`, { build_type: "workflow" });
    const domain = made.ok || made.status === 409 ? await call("PUT", `/repos/${repo}/pages`, { build_type: "workflow", cname: new URL(frontend.url).hostname }) : made;
    if (!domain.ok) iv.io.out(t(`! Switch on Pages (source: GitHub Actions) and enter your domain: https://github.com/${repo}/settings/pages`, `! Schalte Pages ein (Source: GitHub Actions) und trage deine Domain ein: https://github.com/${repo}/settings/pages`));
  }

  for (const [path, content] of files) {
    const there = await call("GET", `/repos/${repo}/contents/${path}`);
    const old = there.ok ? ((await there.json()) as { sha: string; content: string }) : null;
    if (old && path.startsWith("deploy-")) continue; // a script somebody filled in stays
    if (old && Buffer.from(old.content, "base64").toString("utf8") === content) {
      if (path === "quarterstack.yaml") await redeploy(fetch, answer); // nothing to commit, so nothing starts by itself
      continue;
    }
    await readJson(await call("PUT", `/repos/${repo}/contents/${path}`, { message: old ? `Update ${path}` : `Add ${path}`, content: Buffer.from(content).toString("base64"), ...(old && { sha: old.sha }) }), t(`Writing ${path}`, `${path} schreiben`));
  }
  iv.io.out(t("✓ Wrote quarterstack.yaml and the workflows.", "✓ quarterstack.yaml und Workflows geschrieben."));
}

const defaultBranch = async (call: ReturnType<typeof github>, repo: string) => ((await readJson(await call("GET", `/repos/${repo}`), "GitHub")) as { default_branch: string }).default_branch;

export interface RunResult {
  ok: boolean;
  url: string;
  errors: string[];
  todo: string[];
}

/** Starts the deployment again. */
export async function redeploy(fetch: Fetch, { token, repo }: RepositoryAnswer) {
  const call = github(fetch, token);
  const res = await call("POST", `/repos/${repo}/actions/workflows/deploy.yml/dispatches`, { ref: await defaultBranch(call, repo) });
  if (!res.ok) await readJson(res, t("Starting the deployment", "Veröffentlichung starten"));
}

const runs = async (call: ReturnType<typeof github>, repo: string) => {
  const res = await call("GET", `/repos/${repo}/actions/workflows/deploy.yml/runs?per_page=5`);
  return res.ok ? ((await res.json()) as { workflow_runs: { id: number; status: string; conclusion: string; html_url: string }[] }).workflow_runs : [];
};

/** The newest run there is, to recognise the one that comes after it. */
export const latestRun = async (fetch: Fetch, { token, repo }: RepositoryAnswer) => (await runs(github(fetch, token), repo))[0]?.id ?? 0;

/** Waits for the run of the Deploy workflow that comes after `last` and reads what it reports. Null when none finishes in time. */
export async function watchDeployment(fetch: Fetch, { token, repo }: RepositoryAnswer, last: number, tick: () => void, wait = sleep): Promise<RunResult | null> {
  const call = github(fetch, token);
  for (let i = 0; i < 150; i++) {
    await wait(5_000);
    tick();
    const run = (await runs(call, repo)).find((r) => r.id > last);
    if (run?.status !== "completed") continue;
    const jobs = await call("GET", `/repos/${repo}/actions/runs/${run.id}/jobs`);
    const notes: { annotation_level: string; message: string }[] = [];
    for (const job of jobs.ok ? ((await jobs.json()) as { jobs: { id: number }[] }).jobs : []) {
      const a = await call("GET", `/repos/${repo}/check-runs/${job.id}/annotations`);
      if (a.ok) notes.push(...((await a.json()) as typeof notes));
    }
    const mine = notes.filter((n) => !/^Process completed with exit code|is deprecated|are deprecated/i.test(n.message));
    return { ok: run.conclusion === "success", url: run.html_url, errors: mine.filter((n) => n.annotation_level === "failure").map((n) => n.message), todo: mine.filter((n) => n.annotation_level === "warning").map((n) => n.message) };
  }
  return null;
}
