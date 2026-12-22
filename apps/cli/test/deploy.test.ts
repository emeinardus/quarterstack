import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blake2b } from "blakejs";
import { zipSync } from "fflate";
import nacl from "tweetnacl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { VERSION } from "@quarterdeck/config";
import { BACKENDS } from "../src/deploy/backends";
import { composeFile } from "../src/deploy/backends/server";
import { deployCommand, jobsCommand, type DeployDeps } from "../src/deploy/command";
import { FRONTENDS } from "../src/deploy/frontends";
import { openWebspace } from "../src/deploy/frontends/webspace";
import { compareVersions, DeployError, type Files } from "../src/deploy/release";
import { repositoryFiles } from "../src/deploy/repository-files";
import { buildSite } from "../src/deploy/site";
import { backendEnv, checkEnv, parseSpec, secretName } from "../src/deploy/spec";
import { updateCommand, withVersion } from "../src/deploy/update";
import { uploadSite, type Webspace } from "../src/deploy/upload";
import { DATABASES } from "../src/setup/registry";
import { repositoryTarget, suggestApiUrl } from "../src/setup/targets/repository";
import type { Prompt } from "../src/setup/types";
import { runWizard } from "../src/setup/wizard";
import { sftpServer } from "./sftp-server";

/** Deployments go to this folder in memory; without it, to a real SFTP connection. */
const target = vi.hoisted(() => ({ space: null as unknown }));
vi.mock("../src/deploy/sftp", async (original) => {
  const real = await original<typeof import("../src/deploy/sftp")>();
  return { openSftp: (login: Parameters<typeof real.openSftp>[0]) => (target.space ? Promise.resolve(target.space as Webspace) : real.openSftp(login)) };
});

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array | string) => (typeof b === "string" ? b : new TextDecoder().decode(b));
const temp = () => mkdtempSync(join(tmpdir(), "qd-deploy-"));
const ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
const SECRETS = { DATABASE_URL: "postgres://u:p@db.example.org/qd?sslmode=require", SESSION_SECRET: "s".repeat(40), ENCRYPTION_KEY, CRON_SECRET: "c".repeat(32), VERCEL_TOKEN: "vt", FRONTEND_PASSWORD: "pw" };

const YAML = `# mine
version: 1.4.0 # pinned
source: someone/quarterdeck
frontend:
  type: sftp
  url: https://deck.example.org
  host: host.example.org
  user: me
  path: httpdocs
  hostKey: SHA256:${"a".repeat(43)}
backend:
  type: vercel
  url: https://deck-api.example.org
  project: quarterdeck
settings:
  LOG_LEVEL: warn
`;

const web: Files = { "index.html": enc('<div id="root">'), "sw.js": enc("sw"), "config.json": enc("{}"), "assets/a-1.js": enc("a1") };
const API = "https://deck-api.example.org/api";

/** A release as scripts/release-bundle.mjs writes it. */
function releaseFiles(version = "1.4.0"): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {
    "release.json": enc(JSON.stringify({ version, commit: "abc" })),
    "quarterdeck-web.zip": zipSync(web),
    "quarterdeck-serverless.zip": zipSync({ "api/index.js": enc("x"), "lib/quarterdeck.js": enc("y") }),
  };
  files.SHA256SUMS = enc(Object.entries(files).map(([n, d]) => `${createHash("sha256").update(d).digest("hex")}  ${n}\n`).join(""));
  return files;
}

type Handler = (body: any, headers: Headers, url: URL) => unknown | [number, unknown];

/** Routes by "METHOD url-prefix"; the longest match wins. Unknown calls fail the test. */
function fakeHttp(routes: Record<string, Handler>) {
  const calls: { key: string; body: any; auth: string | null }[] = [];
  const http = (async (input: string, init: RequestInit = {}) => {
    const key = `${init.method ?? "GET"} ${input}`;
    const route = Object.keys(routes).filter((r) => key.startsWith(r)).sort((a, b) => b.length - a.length)[0];
    const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    const headers = new Headers(init.headers);
    calls.push({ key, body, auth: headers.get("authorization") });
    if (!route) throw new Error(`unexpected call: ${key}`);
    const got = routes[route]!(body, headers, new URL(input));
    if (got instanceof Response) return got;
    const [status, value] = Array.isArray(got) && typeof got[0] === "number" ? (got as [number, unknown]) : [200, got];
    return value instanceof Uint8Array ? new Response(value as Uint8Array<ArrayBuffer>, { status }) : Response.json(value, { status });
  }) as unknown as typeof fetch;
  return { http, calls, keys: () => calls.map((c) => c.key) };
}

function memorySpace(files: Record<string, Uint8Array> = {}) {
  const log: string[] = [];
  const space: Webspace = {
    list: async () => [...new Set(Object.keys(files).map((f) => f.split("/")[0]!))],
    read: async (p) => files[p] ?? null,
    write: async (p, d) => void ((files[p] = d), log.push(p)),
    remove: async (p) => void (delete files[p], log.push(`-${p}`)),
    close: async () => void log.push("closed"),
  };
  return { space, files, log };
}

const io = () => {
  const out: string[] = [];
  const err: string[] = [];
  return { out: (l: string) => void out.push(l), err: (l: string) => void err.push(l), text: () => [...out, ...err].join("\n") };
};

const cwd = process.cwd();
let dir: string;
beforeEach(() => process.chdir((dir = temp())));
afterEach(() => {
  process.chdir(cwd);
  target.space = null;
});

describe("quarterdeck.yaml", () => {
  it("reads a full file and derives the environment of the backend", () => {
    const spec = parseSpec(`${YAML}  GITHUB_CLIENT_ID: cid\n`);
    const env = backendEnv(spec, { ...SECRETS, QD_GITHUB_CLIENT_SECRET: "gcs", GITHUB_CLIENT_SECRET: "ignored", OTHER: "x" });
    expect(env).toMatchObject({ LOG_LEVEL: "warn", QD_PUBLIC_URL: "https://deck.example.org", QD_API_URL: API, CORS_ORIGINS: "https://deck.example.org", SCHEDULER: "off", GITHUB_CLIENT_SECRET: "gcs", QD_SOURCE_URL: "https://github.com/someone/quarterdeck" });
    expect(env).not.toHaveProperty("OTHER");
    expect(env).not.toHaveProperty("VERCEL_TOKEN");
    expect(checkEnv(env, new Set())).toEqual([]);
  });

  it("names secrets GitHub would refuse differently", () => {
    expect(secretName("GITHUB_CLIENT_SECRET")).toBe("QD_GITHUB_CLIENT_SECRET");
    expect(secretName("DATABASE_URL")).toBe("DATABASE_URL");
  });

  it.each([
    ["a secret in the file", YAML + "  DATABASE_URL: postgres://x\n", /repository secret DATABASE_URL/],
    ["an unknown setting", YAML + "  LOG_LEVL: x\n", /not a setting/],
    ["a derived setting", YAML + "  QD_PUBLIC_URL: https://x.org\n", /follows from the addresses/],
    ["a path in the address", YAML.replace("https://deck.example.org", "https://example.org/deck"), /without a path/],
    ["an unencrypted address", YAML.replace("https://deck.example.org", "http://deck.example.org"), /https/],
    ["an unknown field", YAML.replace("  user: me", "  user: me\n  passwort: x"), /passwort/],
    ["a version that is none", YAML.replace("1.4.0", "latest"), /must be a version/],
    ["no content", "", /frontend/],
  ])("explains %s", (_n, text, message) => expect(() => parseSpec(text)).toThrow(message));

  it("accepts keys the platform already has, and names the missing ones", () => {
    const { ENCRYPTION_KEY: _k, DATABASE_URL: _d, ...some } = SECRETS;
    const env = backendEnv(parseSpec(YAML), some);
    expect(checkEnv(env, new Set(["ENCRYPTION_KEY"]))).toEqual(["DATABASE_URL is missing: add the repository secret DATABASE_URL"]);
  });

  it("compares versions by number", () => {
    expect(["1.10.0", "1.9.0", "1.10.0-rc.2", "1.10.0-rc.10", "0.9.9"].sort(compareVersions)).toEqual(["0.9.9", "1.9.0", "1.10.0-rc.2", "1.10.0-rc.10", "1.10.0"]);
  });
});

describe("upload", () => {
  it("writes index.html last and only what changed the next time", async () => {
    const m = memorySpace();
    const site = buildSite(web, API, "webspace");
    expect(await uploadSite(m.space, site, "1", false)).toEqual({ uploaded: 5, unchanged: 0, removed: 0 });
    expect(m.log).toEqual(["assets/a-1.js", ".htaccess", "config.json", "sw.js", "index.html", ".quarterdeck.json"]);
    expect(dec(m.files["config.json"]!)).toBe(`{"apiUrl":"${API}"}\n`);
    expect(await uploadSite(m.space, site, "1", false)).toEqual({ uploaded: 0, unchanged: 5, removed: 0 });
  });

  it("keeps the files of the version before for one round and never touches foreign ones", async () => {
    const m = memorySpace({ ".well-known": enc("x") });
    const site = (n: number) => buildSite({ ...web, "assets/a-1.js": undefined as never, [`assets/a-${n}.js`]: enc(`a${n}`) }, API, "webspace");
    const clean = (f: Files) => Object.fromEntries(Object.entries(f).filter(([, v]) => v));
    await uploadSite(m.space, clean(site(1)), "1", false);
    m.files["assets/mine.js"] = enc("mine");
    await uploadSite(m.space, clean(site(2)), "2", false);
    await uploadSite(m.space, clean(site(2)), "2", false);
    expect(m.files).toHaveProperty(["assets/a-1.js"]);
    await uploadSite(m.space, clean(site(3)), "3", false);
    expect(Object.keys(m.files).filter((f) => f.startsWith("assets/")).sort()).toEqual(["assets/a-2.js", "assets/a-3.js", "assets/mine.js"]);
  });

  it("refuses a folder with somebody's website unless it may be replaced", async () => {
    const m = memorySpace({ "index.php": enc("shop") });
    await expect(uploadSite(m.space, buildSite(web, API, "webspace"), "1", false)).rejects.toThrow(/not empty \(index.php\)/);
    expect(m.log).toEqual([]);
    await uploadSite(m.space, buildSite(web, API, "webspace"), "1", true);
    expect(m.files).toHaveProperty(["index.php"]);
  });
});

describe("SFTP", () => {
  const login = (s: { port: number; hostKey: string }, more = {}) => ({ type: "sftp", url: "https://deck.example.org", host: "127.0.0.1", port: s.port, user: "me", path: "httpdocs", hostKey: s.hostKey, replace: false, ...more }) as Parameters<typeof openWebspace>[0];

  it.each([false, true])("uploads into the folder (asks for the password as a question: %s)", async (keyboard) => {
    mkdirSync(join(dir, "httpdocs"));
    const server = await sftpServer(dir, "me", "pw", keyboard);
    const space = await openWebspace(login(server), { FRONTEND_PASSWORD: "pw" });
    await uploadSite(space, buildSite(web, API, "webspace"), "1", false);
    expect(await space.read("nothing")).toBeNull();
    await space.remove("nothing");
    const again = await uploadSite(space, buildSite(web, API, "webspace"), "1", false);
    await space.close();
    expect(again.unchanged).toBe(5);
    expect(readFileSync(join(dir, "httpdocs/assets/a-1.js"), "utf8")).toBe("a1");
    expect(existsSync(join(dir, "httpdocs/.htaccess"))).toBe(true);
    await server.close();
  });

  it("sends no password to a server it does not know", async () => {
    const server = await sftpServer(dir, "me", "pw");
    await expect(openWebspace(login(server, { hostKey: undefined }), { FRONTEND_PASSWORD: "pw" })).rejects.toThrow(server.hostKey);
    await expect(openWebspace(login(server, { hostKey: `SHA256:${"b".repeat(43)}` }), { FRONTEND_PASSWORD: "pw" })).rejects.toThrow(/different key/);
    expect(server.passwords).toEqual([]);
    await expect(openWebspace(login(server), { FRONTEND_PASSWORD: "no" })).rejects.toThrow(/does not accept/);
    await expect(openWebspace(login(server), { FRONTEND_PASSWORD: "pw" })).rejects.toThrow(/httpdocs does not exist/);
    await server.close();
  });
});

function vercelRoutes(over: Record<string, Handler> = {}): Record<string, Handler> {
  const V = "https://api.vercel.com";
  return {
    [`GET ${V}/v9/projects/quarterdeck`]: () => [404, { error: { message: "no" } }],
    [`POST ${V}/v11/projects`]: () => ({ id: "p1" }),
    [`POST ${V}/v10/projects/p1/env`]: () => ({}),
    [`POST ${V}/v2/files`]: () => ({}),
    [`POST ${V}/v13/deployments`]: () => ({ id: "d1", readyState: "QUEUED" }),
    [`GET ${V}/v13/deployments/d1`]: () => ({ id: "d1", readyState: "READY", alias: ["quarterdeck-x.vercel.app"] }),
    [`GET ${V}/v9/projects/p1/domains/`]: () => ({ verified: true }),
    [`GET ${V}/v6/domains/`]: () => ({ misconfigured: false }),
    [`GET ${API}/v1/meta`]: () => ({ version: "1.4.0", setupMode: false }),
    "GET https://deck.example.org/config.json": () => ({ apiUrl: API }),
    "GET https://deck.example.org/tasks/": () => new Response('<div id="root">', { headers: { "x-frame-options": "DENY" } }),
    ...over,
  };
}

function setup(routes: Record<string, Handler>, secrets: Record<string, string> = SECRETS) {
  writeFileSync("quarterdeck.yaml", YAML);
  mkdirSync("rel");
  for (const [n, d] of Object.entries(releaseFiles())) writeFileSync(join("rel", n), d);
  const fake = fakeHttp(routes);
  const m = memorySpace();
  target.space = m.space;
  const deps: DeployDeps = { http: fake.http, env: { QD_SECRETS: JSON.stringify(secrets), GITHUB_STEP_SUMMARY: "summary.md" }, wait: async () => {} };
  return { ...fake, m, deps, io: io() };
}

describe("qd deploy", () => {
  it("creates the project, uploads the bundle, sets secrets for production only, then the web app", async () => {
    const s = setup(vercelRoutes());
    expect(await deployCommand(s.io, ["--release", "rel"], s.deps), s.io.text()).toBe(0);
    const env = s.calls.find((c) => c.key.includes("/env?"))!.body as { key: string; type: string; target: string[] }[];
    expect(env.every((e) => e.target.join() === "production")).toBe(true);
    expect(env.find((e) => e.key === "DATABASE_URL")!.type).toBe("sensitive");
    const dep = s.calls.find((c) => c.key.startsWith("POST https://api.vercel.com/v13"))!.body;
    expect(dep.files.map((f: { file: string }) => f.file)).toEqual(["api/index.js", "lib/quarterdeck.js"]);
    expect(dep.target).toBe("production");
    expect(s.m.log.at(-1)).toBe("closed");
    expect(s.io.text()).not.toContain("Still to do");
    expect(readFileSync("summary.md", "utf8")).toContain("https://deck.example.org");
  });

  it("changes nothing when a secret is missing", async () => {
    const { SESSION_SECRET: _s, ...rest } = SECRETS;
    const s = setup(vercelRoutes(), rest);
    expect(await deployCommand(s.io, ["--release", "rel"], s.deps)).toBe(1);
    expect(s.io.text()).toContain("SESSION_SECRET is missing");
    expect(s.keys().every((k) => k.startsWith("GET"))).toBe(true);
    expect(s.m.log).toEqual([]);
  });

  it("names the DNS record and still puts the web app online", async () => {
    const s = setup(
      vercelRoutes({
        "GET https://api.vercel.com/v9/projects/p1/domains/": () => [404, {}],
        "POST https://api.vercel.com/v10/projects/p1/domains": () => ({ verified: false, verification: [{ type: "TXT", domain: "_vercel.example.org", value: "vc=1" }] }),
        "GET https://api.vercel.com/v6/domains/": () => ({ misconfigured: true, recommendedCNAME: [{ rank: 1, value: "abc.vercel-dns-0.com." }] }),
        "GET https://quarterdeck-x.vercel.app/api/v1/meta": () => [401, {}],
      }),
    );
    expect(await deployCommand(s.io, ["--release", "rel"], s.deps)).toBe(0);
    expect(s.io.text()).toContain("CNAME  deck-api.example.org  →  abc.vercel-dns-0.com");
    expect(s.io.text()).toContain("TXT  _vercel.example.org  →  vc=1");
    expect(s.io.text()).toContain("only under your own domain");
    expect(s.m.files).toHaveProperty(["index.html"]);
  });

  it.each([
    ["the build fails", { "GET https://api.vercel.com/v13/deployments/d1": () => ({ id: "d1", readyState: "ERROR", errorMessage: "npm broke" }) }, /npm broke/],
    ["the new backend does not start", { [`GET ${API}/v1/meta`]: () => [503, { detail: "database not reachable" }] }, /database not reachable/],
    ["the old version keeps answering", { [`GET ${API}/v1/meta`]: () => ({ version: "1.3.0" }) }, /still answers as version 1.3.0/],
    ["the project deploys from Git too", { "GET https://api.vercel.com/v9/projects/quarterdeck": () => ({ id: "p1", link: { type: "github" } }), "GET https://api.vercel.com/v10/projects/p1/env": () => ({ envs: [] }) }, /connected to a Git repository/],
    ["the token is wrong", { "GET https://api.vercel.com/v9/projects/quarterdeck": () => [403, { error: { message: "Not authorized" } }] }, /Check VERCEL_TOKEN/],
  ])("leaves the web app alone when %s", async (_n, over, message) => {
    const s = setup(vercelRoutes(over as Record<string, Handler>));
    expect(await deployCommand(s.io, ["--release", "rel"], s.deps)).toBe(1);
    expect(s.io.text()).toMatch(message);
    expect(s.m.log).toEqual([]);
  });

  it("notices a web server that ignores .htaccess or shows another folder", async () => {
    const s = setup(vercelRoutes({ "GET https://deck.example.org/tasks/": () => [404, "nope"] }));
    expect(await deployCommand(s.io, ["--release", "rel"], s.deps)).toBe(0);
    expect(s.io.text()).toMatch(/does not use the uploaded .htaccess/);
    const other = setup2(vercelRoutes({ "GET https://deck.example.org/config.json": () => [404, "nope"] }), s);
    expect(await deployCommand(other.io, ["--release", "rel"], other.deps)).toBe(0);
    expect(other.io.text()).toMatch(/does not show the files/);
  });

  it("writes a folder for other hosts, with a fallback page for GitHub Pages", async () => {
    const s = setup({ [`GET ${API}/v1/meta`]: () => ({ version: "1.3.0" }) });
    writeFileSync("quarterdeck.yaml", `version: edge\nfrontend: { type: github-pages, url: https://deck.example.org }\nbackend: { type: external, url: ${API} }\n`);
    expect(await deployCommand(s.io, ["--release", "rel"], s.deps)).toBe(0);
    expect(readFileSync("site/404.html")).toEqual(readFileSync("site/index.html"));
    expect(JSON.parse(readFileSync("site/config.json", "utf8"))).toEqual({ apiUrl: API });
    expect(s.io.text()).toContain("runs 1.3.0, the web app 1.4.0");
  });

  it("downloads the pinned version and refuses changed files", async () => {
    const files = releaseFiles();
    const R = "https://api.github.com/repos/someone/quarterdeck/releases";
    const routes: Record<string, Handler> = {
      ...vercelRoutes(),
      [`GET ${R}/tags/v1.4.0`]: () => ({ assets: Object.keys(files).map((name) => ({ name, url: `${R}/assets/${name}` })) }),
      [`GET ${R}/assets/`]: (_b, _h, url) => files[url.pathname.split("/").at(-1)!],
    };
    const s = setup(routes, { ...SECRETS, QUARTERDECK_TOKEN: "qt" });
    expect(await deployCommand(s.io, [], s.deps), s.io.text()).toBe(0);
    expect(s.calls[0]!.auth).toBe("Bearer qt");
    files["quarterdeck-serverless.zip"] = zipSync({ "api/index.js": enc("evil") });
    const t = setup2(routes, s);
    expect(await deployCommand(t.io, [], t.deps)).toBe(1);
    expect(t.io.text()).toContain("does not match its checksum");
  });

  it("calls the background jobs and reports a failure", async () => {
    const s = setup({ [`POST ${API}/v1/internal/digest/run`]: () => ({}), [`POST ${API}/v1/internal/usage/run`]: () => [401, {}] });
    expect(await jobsCommand(s.io, s.deps)).toBe(1);
    expect(s.calls[0]!.auth).toBe(`Bearer ${SECRETS.CRON_SECRET}`);
    expect(s.io.text()).toContain("✗ usage: HTTP 401");
  });
});

function setup2(routes: Record<string, Handler>, before: ReturnType<typeof setup>) {
  const fake = fakeHttp(routes);
  target.space = memorySpace().space;
  return { ...fake, io: io(), deps: { ...before.deps, http: fake.http } };
}

describe("qd update", () => {
  const R = "https://api.github.com/repos/someone/quarterdeck/releases";
  const rel = (tag_name: string, more = {}) => ({ tag_name, body: `Notes ${tag_name} by @octocat`, html_url: `https://x/${tag_name}`, draft: false, prerelease: false, ...more });
  const releases = () => [rel("v1.5.0"), rel("v1.10.0"), rel("v1.4.0"), rel("v2.0.0", { prerelease: true }), rel("edge")];

  it("changes only the version in the file", async () => {
    const s = setup({ [`GET ${R}`]: releases });
    expect(await updateCommand(s.io, [], s.deps)).toBe(0);
    expect(readFileSync("quarterdeck.yaml", "utf8")).toBe(YAML.replace("1.4.0", "1.10.0"));
    expect(withVersion(YAML, "1.4.0")).toBe(YAML);
  });

  it("opens one pull request with all notes, and leaves it alone the next day", async () => {
    const G = "https://api.github.com/repos/me/instance";
    const file = (text: string) => ({ sha: "f1", content: Buffer.from(text).toString("base64") });
    let branch: string | null = null;
    let pr: Record<string, unknown> | null = null;
    const routes: Record<string, Handler> = {
      [`GET ${R}`]: releases,
      [`GET ${G}`]: () => ({ default_branch: "main" }),
      [`GET ${G}/git/ref/heads/main`]: () => ({ object: { sha: "h1" } }),
      [`GET ${G}/contents/quarterdeck.yaml?ref=main`]: () => file(YAML),
      [`GET ${G}/contents/quarterdeck.yaml?ref=quarterdeck-update`]: () => (branch ? file(branch) : [404, {}]),
      [`GET ${G}/pulls`]: () => Response.json(pr ? [pr] : []),
      [`POST ${G}/git/refs`]: () => ({}),
      [`PUT ${G}/contents/quarterdeck.yaml`]: (b) => ((branch = Buffer.from(b.content, "base64").toString()), {}),
      [`POST ${G}/pulls`]: (b) => (pr = { ...b, number: 1, html_url: "https://pr" }),
    };
    const s = setup(routes);
    const deps = { ...s.deps, env: { ...s.deps.env, GH_TOKEN: "t", GITHUB_REPOSITORY: "me/instance" } };
    expect(await updateCommand(s.io, ["--pull-request"], deps), s.io.text()).toBe(0);
    expect(pr).toMatchObject({ title: "Update Quarterdeck to 1.10.0", head: "quarterdeck-update", base: "main" });
    expect(pr!.body).toContain("## 1.5.0");
    expect(pr!.body).not.toContain("@octocat");
    expect(branch).toBe(YAML.replace("1.4.0", "1.10.0"));
    const n = s.calls.length;
    expect(await updateCommand(s.io, ["--pull-request"], deps)).toBe(0);
    expect(s.calls.slice(n).every((c) => c.key.startsWith("GET"))).toBe(true);
    expect(s.io.text()).toContain("Already proposed");
  });
});

describe("the repository", () => {
  it("has valid workflows, and its script downloads and checks the pinned program", () => {
    const files = Object.fromEntries(
      repositoryFiles({ version: "1.4.0", source: "someone/fork", usualSource: "owner/quarterdeck", frontend: { type: "github-pages", url: "https://deck.example.org" }, backend: { type: "vercel", url: "https://a.example.org", project: "q" }, settings: {} }, 7),
    );
    const deploy = parse(files[".github/workflows/deploy.yml"]!);
    expect(deploy.jobs.deploy.steps.map((x: { uses?: string; run?: string }) => (x.uses ?? x.run)!.split("@")[0])).toEqual(["actions/checkout", "actions/setup-node", "sh .github/get-qd.sh", "node qd.cjs deploy", "actions/upload-pages-artifact", "actions/deploy-pages"]);
    expect(deploy.permissions).toEqual({ contents: "read", pages: "write", "id-token": "write" });
    expect(parse(files[".github/workflows/update.yml"]!).on.schedule[0].cron).toBe("7 5 * * *");
    expect(parse(files[".github/workflows/jobs.yml"]!).jobs.jobs.steps).toHaveLength(4);
    parseSpec(files["quarterdeck.yaml"]!);

    writeFileSync("quarterdeck.yaml", files["quarterdeck.yaml"]!);
    writeFileSync("get.sh", files[".github/get-qd.sh"]!);
    mkdirSync("bin");
    writeFileSync(
      "bin/gh",
      `#!/bin/sh
echo "$@" >> args
case "$*" in
  *releases/tags*qd.cjs*) echo url/program ;;
  *releases/tags*) echo url/sums ;;
  *url/program*) printf program ;;
  *url/sums*) echo "$(printf \${FAKE:-program} | sha256sum | cut -d' ' -f1)  qd.cjs" ;;
esac
`,
    );
    chmodSync("bin/gh", 0o755);
    const run = (more = {}) => execFileSync("sh", ["get.sh"], { env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, ...more }, stdio: "pipe" });
    run();
    expect(readFileSync("args", "utf8")).toContain("api repos/someone/fork/releases/tags/v1.4.0");
    expect(() => run({ FAKE: "other" })).toThrow();
  });

  it("suggests an address for the API next to the web app", () => {
    expect(suggestApiUrl("https://deck.example.org")).toBe("https://deck-api.example.org");
    expect(suggestApiUrl("https://example.org")).toBe("https://api.example.org");
  });

  it("is created by qd setup, with sealed secrets and the file that starts the deployment last", async () => {
    const box = nacl.box.keyPair();
    const opened: Record<string, string> = {};
    const G = "https://api.github.com";
    const written: string[] = [];
    let content = "";
    const routes: Record<string, Handler> = {
      [`GET ${G}/user`]: () => ({ login: "me" }),
      [`GET ${G}/repos/me/instance`]: () => [404, {}],
      [`GET ${G}/repos/emeinardus/quarterdeck`]: (_b, h) => (h.get("authorization") ? { ok: 1 } : [404, {}]),
      [`GET ${G}/repos/emeinardus/quarterdeck/releases`]: () => Response.json([]),
      [`POST ${G}/user/repos`]: () => [201, {}],
      [`GET ${G}/repos/me/instance/actions/secrets/public-key`]: () => ({ key: Buffer.from(box.publicKey).toString("base64"), key_id: "k" }),
      [`PUT ${G}/repos/me/instance/actions/secrets/`]: (b, _h, url) => {
        const sealed = Buffer.from(b.encrypted_value, "base64");
        const epk = sealed.subarray(0, 32);
        const nonce = blake2b(Buffer.concat([epk, box.publicKey]), undefined, 24);
        opened[url.pathname.split("/").at(-1)!] = dec(nacl.box.open(sealed.subarray(32), nonce, epk, box.secretKey)!);
        return new Response(null, { status: 201 });
      },
      [`PUT ${G}/repos/me/instance/actions/permissions/workflow`]: () => new Response(null, { status: 204 }),
      [`PUT ${G}/repos/me/instance/contents/`]: (b, _h, url) => {
        written.push(url.pathname.split("/contents/")[1]!);
        content = Buffer.from(b.content, "base64").toString();
        return {};
      },
    };
    const fake = fakeHttp(routes);
    const answers: (string | boolean)[] = [
      "repository", "ghtoken", "instance", "", "readtoken",
      "vercel", "vt", "", "", "fra1",
      "sftp", "host.example.org", "", true, "me", "wrong", "host.example.org", "", true, "me", "pw", "", // wrong password once
      "postgres", SECRETS.DATABASE_URL,
      "http://deck.example.org", "https://deck.example.org", "",
      true, false, true, false, "cid", "csecret", false, false, "log", true,
    ];
    const lines: string[] = [];
    const next = (q: string) => {
      if (!answers.length) throw new Error(`unexpected question: ${q}`);
      return answers.shift()!;
    };
    const prompt: Prompt = { out: (l) => void lines.push(l), ask: async (q, d) => (next(q) as string) || d || "", secret: async (q) => next(q) as string, choose: async (q) => next(q) as never, confirm: async (q) => { const a = next(q); if (typeof a !== "boolean") throw new Error(`yes/no expected for: ${q}, got ${a}`); return a; } };
    const wizard = repositoryTarget({
      knownToken: () => null,
      ssh: { readHostKey: async () => `SHA256:${"a".repeat(43)}`, run: async () => "", openWebspace: async (_s, secrets) => {
        if (secrets.FRONTEND_PASSWORD !== "pw") throw new DeployError("does not accept the user name");
        return memorySpace((_s.path === "." ? { "httpdocs/x": enc("") } : {}) as Files).space;
      } },
    });
    await runWizard({ prompt, fetch: fake.http as never, envFile: "x" }, { targets: [wizard], databases: DATABASES });
    expect(answers).toEqual([]);
    expect(written.at(-1)).toBe("quarterdeck.yaml");
    const spec = parseSpec(content);
    expect(spec).toMatchObject({ version: "edge", frontend: { type: "sftp", path: "httpdocs", url: "https://deck.example.org" }, backend: { url: "https://deck-api.example.org", region: "fra1" }, settings: { GITHUB_CLIENT_ID: "cid" } });
    expect(opened).toMatchObject({ FRONTEND_PASSWORD: "pw", VERCEL_TOKEN: "vt", QUARTERDECK_TOKEN: "readtoken", DATABASE_URL: SECRETS.DATABASE_URL, QD_GITHUB_CLIENT_SECRET: "csecret" });
    expect(checkEnv(backendEnv(spec, opened), new Set())).toEqual([]);
    const all = lines.join("\n") + fake.calls.map((c) => JSON.stringify(c.body)).join("\n") + content;
    for (const secret of ["csecret", "readtoken", SECRETS.DATABASE_URL, opened.ENCRYPTION_KEY!]) expect(all).not.toContain(secret);
    expect(lines.join("\n")).not.toContain("Let a cron service");
    expect(VERSION).toMatch(/^\d/);
  });
});

const BASE = "version: 1.4.0\nsource: someone/quarterdeck\n";
const FN = Object.fromEntries(Object.entries(SECRETS).filter(([k]) => !["VERCEL_TOKEN", "FRONTEND_PASSWORD", "CRON_SECRET"].includes(k)));

describe("places", () => {
  it("lists every place under one name, none of them preselected", () => {
    expect(BACKENDS.map((b) => b.type)).toEqual(["server", "vercel", "script", "external"]);
    expect(FRONTENDS.map((f) => f.type)).toEqual(["backend", "sftp", "ftps", "github-pages", "script", "external"]);
    expect(() => parseSpec(`${BASE}frontend: { type: external, url: https://a.org }\nbackend: { type: azure, url: https://b.org }\n`)).toThrow(/backend.type: .*'server' \| 'vercel' \| 'script'/);
    expect(() => parseSpec(`${BASE}frontend: { type: backend, url: https://a.org }\nbackend: { type: vercel, url: https://b.org, project: x }\n`)).toThrow(/have to be the same/);
  });

  it("puts web app and API on Vercel under one address", async () => {
    const s = setup(vercelRoutes({ "GET https://deck.example.org/api/v1/meta": () => ({ version: "1.4.0" }) }));
    writeFileSync("quarterdeck.yaml", `${BASE}frontend: { type: backend, url: https://deck.example.org }\nbackend: { type: vercel, url: https://deck.example.org, project: quarterdeck }\n`);
    writeFileSync("rel/quarterdeck-serverless.zip", zipSync({ "api/index.js": enc("x"), "vercel.json": enc(readFileSync(join(cwd, "deploy/serverless/vercel.json"), "utf8")) }));
    const sums = ["release.json", "quarterdeck-web.zip", "quarterdeck-serverless.zip"].map((n) => `${createHash("sha256").update(readFileSync(join("rel", n))).digest("hex")}  ${n}\n`);
    writeFileSync("rel/SHA256SUMS", sums.join(""));
    expect(await deployCommand(s.io, ["--release", "rel"], s.deps), s.io.text()).toBe(0);
    const uploads = s.calls.filter((c) => c.key.includes("/v2/files")).map((c) => dec(c.body));
    expect(uploads).toContain('{"apiUrl":"/api"}\n');
    const config = JSON.parse(uploads.find((u) => u.includes("maxDuration"))!);
    expect(config.rewrites.at(-1)).toEqual({ source: "/(.*)", destination: "/index.html" });
    const env = s.calls.find((c) => c.key.includes("/env?"))!.body as { key: string }[];
    expect(env.map((e) => e.key)).not.toContain("QD_API_URL");
    expect(s.m.log).toEqual([]);
    expect(await deployCommand(s.io, ["--web-only", "--release", "rel"], s.deps)).toBe(1);
  });

  it("hands everything to a script for any other system", async () => {
    const s = setup({ "GET https://api.example.org/api/v1/meta": () => ({ version: "1.4.0" }), "GET https://deck.example.org/config.json": () => ({ apiUrl: "https://api.example.org/api" }), "GET https://deck.example.org/tasks/": () => new Response('<div id="root">', { headers: { "x-frame-options": "DENY" } }) }, { ...FN, CLOUD_TOKEN: "ct", QD_GITHUB_CLIENT_SECRET: 'a"$b\nc' });
    writeFileSync("quarterdeck.yaml", `${BASE}frontend: { type: script, url: https://deck.example.org }\nbackend: { type: script, url: https://api.example.org }\nsettings: { GITHUB_CLIENT_ID: cid }\n`);
    writeFileSync("deploy-backend.sh", 'set -eu\ncp "$QD_ENV_JSON" env.json\necho "$QD_VERSION $QD_IMAGE $CLOUD_TOKEN ${QD_SECRETS-none}" > seen\ntest -f "$QD_FUNCTIONS/api/index.js"\ngrep -q "^SESSION_SECRET=" "$QD_ENV_FILE"\n');
    writeFileSync("deploy-frontend.sh", 'cp "$QD_SITE/config.json" site.json\n');
    expect(await deployCommand(s.io, ["--release", "rel"], s.deps), s.io.text()).toBe(0);
    expect(readFileSync("seen", "utf8").trim()).toBe("1.4.0 ghcr.io/someone/quarterdeck:1.4.0 ct none");
    const env = JSON.parse(readFileSync("env.json", "utf8"));
    expect(env.GITHUB_CLIENT_SECRET).toBe('a"$b\nc');
    expect(env).not.toHaveProperty("SCHEDULER");
    expect(JSON.parse(readFileSync("site.json", "utf8")).apiUrl).toBe("https://api.example.org/api");
    writeFileSync("deploy-backend.sh", "exit 3");
    writeFileSync("site.json", "old");
    expect(await deployCommand(s.io, ["--release", "rel"], s.deps)).toBe(1);
    expect(s.io.text()).toContain("ended with exit code 3");
    expect(readFileSync("site.json", "utf8")).toBe("old");
  });

  describe("server", () => {
    const DOCKER = `#!/bin/sh
echo "docker $*" >> "$HOME/calls"
case "$*" in
  "compose version"*) echo 2.40.0 ;;
  info*) echo 28 ;;
  "login "*) cat > "$HOME/login" ;;
  "pull "*) [ -z "$(cat "$HOME/private" 2>/dev/null)" ] || [ -f "$HOME/login" ] || { echo "denied: denied" >&2; exit 1; } ;;
  *"images -q"*) cat "$HOME/image" 2>/dev/null; true ;;
  *"up -d"*) echo bbbbbbbbbbbb > "$HOME/image" ;;
  *"exec -T"*) cat "$HOME/meta" ;;
  *logs*) echo "log line" ;;
esac
`;
    const yaml = (port: number, hostKey: string, more = "") => `${BASE}frontend: { type: backend, url: https://deck.example.org }\nbackend: { type: server, url: https://deck.example.org, host: 127.0.0.1, port: ${port}, user: me, hostKey: "${hostKey}" }\n${more}`;

    async function prepare(more = "", secrets: Record<string, string> = {}) {
      const home = temp();
      mkdirSync(join(home, "bin"));
      writeFileSync(join(home, "bin/docker"), DOCKER);
      chmodSync(join(home, "bin/docker"), 0o755);
      writeFileSync(join(home, "bin/stat"), "#!/bin/sh\necho 998\n");
      chmodSync(join(home, "bin/stat"), 0o755);
      writeFileSync(join(home, "meta"), '{"version":"1.4.0","setupMode":false}');
      const ssh = await sftpServer(home, "me", "pw");
      const s = setup({ "GET https://deck.example.org/api/v1/meta": () => ({ version: "1.4.0" }) }, { ...FN, BACKEND_PASSWORD: "pw", ...secrets });
      writeFileSync("quarterdeck.yaml", yaml(ssh.port, ssh.hostKey, more));
      return { ...s, home, ssh, read: (f: string) => readFileSync(join(home, f), "utf8") };
    }

    it("writes a private compose file, starts the image and removes only the one it replaced", async () => {
      const s = await prepare("", { DATABASE_URL: "sqlite:///data/quarterdeck.db", SESSION_SECRET: `$HOME'"\${x}${"s".repeat(32)}` });
      writeFileSync(join(s.home, "image"), "aaaaaaaaaaaa\n");
      expect(await deployCommand(s.io, ["--release", "rel"], s.deps), s.io.text()).toBe(0);
      expect(statSync(join(s.home, "quarterdeck/compose.yaml")).mode & 0o777).toBe(0o600);
      const compose = parse(s.read("quarterdeck/compose.yaml"));
      expect(compose.services.quarterdeck.image).toBe("ghcr.io/someone/quarterdeck:1.4.0");
      expect(compose.services.quarterdeck.environment.SESSION_SECRET).toContain("$$HOME'\"$${x}");
      expect(compose.services.quarterdeck.environment).toMatchObject({ TRUST_PROXY: "true", QD_PUBLIC_URL: "https://deck.example.org" });
      expect(compose.services.quarterdeck.environment).not.toHaveProperty("SCHEDULER");
      expect(compose.services.quarterdeck.ports).toBeUndefined();
      expect(compose.services.caddy.command).toContain("deck.example.org");
      expect(s.read("calls")).toContain("image rm aaaaaaaaaaaa");
      expect(s.ssh.log.join("\n")).not.toContain("s".repeat(32)); // nothing secret on a command line
      expect(s.io.text()).not.toContain("Still to do");
      await s.ssh.close();
    });

    it("signs in for a private image, and says what is missing without it", async () => {
      const s = await prepare();
      writeFileSync(join(s.home, "private"), "1");
      expect(await deployCommand(s.io, ["--release", "rel"], s.deps)).toBe(1);
      expect(s.io.text()).toContain("REGISTRY_TOKEN");
      expect(existsSync(join(s.home, "quarterdeck/compose.yaml"))).toBe(false);
      s.deps.env.QD_SECRETS = JSON.stringify({ ...FN, BACKEND_PASSWORD: "pw", REGISTRY_TOKEN: "rt" });
      expect(await deployCommand(s.io, ["--release", "rel"], s.deps)).toBe(0);
      expect(s.read("login")).toBe("rt");
      expect(s.read("calls")).toContain("docker logout ghcr.io");
      await s.ssh.close();
    });

    it("shows the log when the new version does not come up", async () => {
      const s = await prepare();
      writeFileSync(join(s.home, "meta"), "ECONNREFUSED");
      expect(await deployCommand(s.io, ["--release", "rel"], s.deps)).toBe(1);
      expect(s.io.text()).toMatch(/does not work: ECONNREFUSED\nlog line/);
      await s.ssh.close();
    });

    it("gives reviews what they need, and nothing of it otherwise", async () => {
      const s = await prepare("settings: { REVIEW_RUNNER: docker }\n", { CLAUDE_CODE_OAUTH_TOKEN: "t" });
      expect(await deployCommand(s.io, ["--release", "rel"], s.deps), s.io.text()).toBe(0);
      const q = parse(s.read("quarterdeck/compose.yaml")).services.quarterdeck;
      const work = q.environment.REVIEW_WORK_DIR as string;
      expect(work).toMatch(/\/quarterdeck\/reviews$/);
      expect(q.volumes).toEqual(["data:/data", "/var/run/docker.sock:/var/run/docker.sock", `${work}:${work}`]);
      expect(q.group_add).toEqual(["998"]);
      expect(q.environment.REVIEW_RUNNER_IMAGE).toBe("ghcr.io/someone/quarterdeck-runner:1.4.0");
      expect(composeFile("i", {}, "https://a.org", "own", "127.0.0.1:9000")).not.toContain("docker.sock");
      expect(parse(composeFile("i", {}, "https://a.org", "own", "127.0.0.1:9000")).services).toEqual({ quarterdeck: { image: "i", restart: "unless-stopped", environment: {}, volumes: ["data:/data"], ports: ["127.0.0.1:9000:8080"] } });
      await s.ssh.close();
    });
  });

  it("the wizard goes to a server of one's own with SQLite, one address, and a new key", async () => {
    const G = "https://api.github.com";
    const written: Record<string, string> = {};
    const box = nacl.box.keyPair();
    const saved: string[] = [];
    const { http } = fakeHttp({
      [`GET ${G}/user`]: () => ({ login: "me" }),
      [`GET ${G}/repos/me/instance`]: () => [404, {}],
      [`GET ${G}/repos/emeinardus/quarterdeck`]: () => ({}),
      [`GET ${G}/repos/emeinardus/quarterdeck/releases`]: () => Response.json([]),
      [`POST ${G}/user/repos`]: () => [201, {}],
      [`GET ${G}/repos/me/instance/actions/secrets/public-key`]: () => ({ key: Buffer.from(box.publicKey).toString("base64"), key_id: "k" }),
      [`PUT ${G}/repos/me/instance/actions/`]: (_b, _h, url) => (saved.push(url.pathname.split("/").at(-1)!), new Response(null, { status: 204 })),
      [`PUT ${G}/repos/me/instance/contents/`]: (b, _h, url) => ((written[url.pathname.split("/contents/")[1]!] = Buffer.from(b.content, "base64").toString()), {}),
    });
    const answers: (string | boolean)[] = ["repository", "gt", "instance", "", "server", "1.2.3.4", "", true, "me", "key", "", "caddy", "backend", "sqlite", "", "https://deck.example.org", true, false, false, false, "log", false, true];
    const asked: string[] = [];
    const next = (q: string) => {
      asked.push(q);
      if (!answers.length) throw new Error(`unexpected question: ${q}`);
      return answers.shift()!;
    };
    let options = "";
    const prompt: Prompt = { out: () => {}, ask: async (q, d) => (next(q) as string) || d || "", secret: async (q) => next(q) as string, choose: async (q, o) => ((options += JSON.stringify(o)), next(q) as never), confirm: async (q) => next(q) as boolean };
    const wizard = repositoryTarget({ knownToken: () => null, ssh: { readHostKey: async () => `SHA256:${"a".repeat(43)}`, run: async (login) => (login.privateKey ? "2.40.0" : ""), openWebspace: async () => memorySpace().space } });
    const r = await runWizard({ prompt, fetch: http as never, envFile: "x" }, { targets: [wizard], databases: DATABASES });
    expect(answers).toEqual([]);
    expect(options).toContain("No Claude reviews"); // the limits of a place are shown with it
    expect(r.values.DATABASE_URL).toBe("sqlite:///data/quarterdeck.db");
    expect(Object.keys(written)).not.toContain(".github/workflows/jobs.yml");
    const spec = parseSpec(written["quarterdeck.yaml"]!);
    expect(spec).toMatchObject({ frontend: { type: "backend" }, backend: { type: "server", host: "1.2.3.4", https: "caddy", url: "https://deck.example.org" } });
    expect(saved).toEqual(expect.arrayContaining(["BACKEND_SSH_KEY", "DATABASE_URL", "SESSION_SECRET", "ENCRYPTION_KEY"]));
    expect(saved).not.toContain("CRON_SECRET");
  });
});
