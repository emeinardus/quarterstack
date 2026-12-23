import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blake2b } from "blakejs";
import nacl from "tweetnacl";
import { parse } from "yaml";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseEnvFile } from "@quarterstack/config";
import { firstAccountCode } from "@quarterstack/core";
import type { SshTools } from "../src/deploy/adapter";
import { DeployError } from "../src/deploy/release";
import { backendEnv, checkEnv, parseSpec } from "../src/deploy/spec";
import { isForeign, siteOf, suggestApiAddress, toAddress } from "../src/setup/address";
import { connectionLink } from "../src/setup/databases/postgres";
import { keepWizard } from "../src/setup/folder";
import { colors, fit, large, paint, wrap } from "../src/setup/look";
import { setLang } from "../src/setup/i18n";
import type { TerminalIo } from "../src/setup/interview";
import type { Fetch } from "../src/setup/types";
import { askLanguage, runWizard, type WizardDeps } from "../src/setup/wizard";

/** What is typed, each with a part of the question it belongs to. Fails when another question comes. */
type Script = [question: string, typed: string][];

function terminal(script: Script) {
  let since = "";
  let all = "";
  const answer = (prompt: string) => {
    const next = script.shift();
    if (!next) throw new Error(`unexpected question: ${since}${prompt}`);
    if (!`${since}${prompt}`.includes(next[0])) throw new Error(`expected "${next[0]}", but asked: ${since}${prompt}`);
    all += prompt + "\n";
    since = "";
    return Promise.resolve(next[1]);
  };
  const io: TerminalIo = { out: (l) => void ((since += `${l}\n`), (all += `${l}\n`)), line: answer, hidden: answer, suspend: (run) => run() };
  return { io, left: script, text: () => all };
}

type Reply = unknown | ((body: any, headers: Record<string, string>, url: URL) => unknown);
/** Answers by "METHOD url-prefix", the longest match wins; [status, body, headers?] sets a status. */
function web(routes: Record<string, Reply>) {
  const calls: { key: string; body: any }[] = [];
  const fetch: Fetch = async (url, init = {}) => {
    const key = `${init.method ?? "GET"} ${url}`;
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ key, body });
    const route = Object.keys(routes).filter((r) => key.startsWith(r)).sort((a, b) => b.length - a.length)[0];
    if (!route) throw new Error(`unexpected call: ${key}`);
    let got = routes[route];
    if (typeof got === "function") got = got(body, init.headers ?? {}, new URL(url));
    const [status, json, headers = {}] = Array.isArray(got) && typeof got[0] === "number" ? (got as [number, unknown, Record<string, string>?]) : [200, got];
    return { ok: status < 400, status, headers: { get: (n) => headers[n.toLowerCase()] ?? null }, json: async () => json, text: async () => JSON.stringify(json) };
  };
  return { fetch, calls };
}

const noSsh: SshTools = { readHostKey: () => Promise.reject(new Error("no ssh")), run: () => Promise.reject(new Error("no ssh")), openWebspace: () => Promise.reject(new Error("no ssh")) };
const deps = (more: Partial<WizardDeps>): WizardDeps => ({ io: terminal([]).io, fetch: web({}).fetch, gh: { token: () => null, addRights: () => false }, ssh: noSsh, tryDatabase: async () => null, envFile: join(dir, "quarterstack.env"), folder: join(dir, "Quarterstack"), wait: async () => {}, ...more });

const cwd = process.cwd();
let dir: string;
beforeEach(() => process.chdir((dir = mkdtempSync(join(tmpdir(), "qs-wiz-")))));
afterEach(() => {
  process.chdir(cwd);
  setLang("en");
});

const LINK = "postgresql://u:geheim@ep-cold-hill-1.c-1.eu-central-1.aws.neon.tech/neondb?sslmode=require";

describe("addresses", () => {
  it("completes what people type and knows what belongs together", () => {
    expect(toAddress("deck.example.org/")).toBe("https://deck.example.org");
    expect(toAddress("localhost:8080")).toBe("http://localhost:8080");
    expect(toAddress("http://a.b")).toBe("http://a.b");
    expect(siteOf("a.b.example.co.uk")).toBe("example.co.uk");
    expect(suggestApiAddress("https://deck.example.org")).toBe("https://deck-api.example.org");
    expect(suggestApiAddress("https://example.org")).toBe("https://api.example.org");
    expect(isForeign("hosting1.a1.netcup.net")).toBe(true);
    expect(isForeign("deck.example.org")).toBe(false);
    expect(connectionLink(`psql '${LINK}'`)).toBe(LINK);
  });
});

describe("qs setup on this computer", () => {
  it("asks three things and writes a private file", async () => {
    const s = terminal([["How should Quarterstack run", "2"], ["Under which address", ""], ["Where should the data be stored", "1"], ["Path of the database", ""], ["Connect GitHub now", ""], ["Set up some of it", ""], ["Enter: go ahead", ""]]);
    const r = await runWizard(deps({ io: s.io }));
    expect(s.left).toEqual([]);
    expect(statSync("quarterstack.env").mode & 0o777).toBe(0o600);
    const env = parseEnvFile(readFileSync("quarterstack.env", "utf8"));
    expect(env).toMatchObject({ QS_PUBLIC_URL: "http://localhost:8080", AUTH_METHODS: "local", DATABASE_URL: `sqlite://${join(dir, "quarterstack.db")}` });
    expect(s.text()).toContain(firstAccountCode(r.values.SESSION_SECRET!));
    expect(env).not.toHaveProperty("GITHUB_WEBHOOK_SECRET");
  });

  it("keeps the keys of an instance that is there already", async () => {
    const go = async () => {
      await runWizard(deps({ io: terminal([["run", "2"], ["address", "deck.example.org"], ["data", "1"], ["Path", ""], ["GitHub", ""], ["Set up", "y"], ["Send e-mails", ""], ["Push", "y"], ["E-mail address for the push", "me@example.org"], ["Single sign-on", ""], ["Claude review", ""], ["Enter: go ahead", ""]]).io }));
      return parseEnvFile(readFileSync("quarterstack.env", "utf8"));
    };
    const first = await go();
    expect(first).toMatchObject({ QS_PUBLIC_URL: "https://deck.example.org", VAPID_SUBJECT: "mailto:me@example.org" });
    const second = await go();
    for (const k of ["SESSION_SECRET", "ENCRYPTION_KEY", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"]) expect(second[k], k).toBe(first[k]);
    expect(existsSync("quarterstack.env.bak")).toBe(true);
  });

  it("goes back with <, and changes one part from the summary without asking the rest again", async () => {
    const s = terminal([
      ["run", "2"], ["address", "a.example.org"], ["data be stored", "<"], ["address", "b.example.org"], ["data be stored", "2"], ["Link", LINK], ["GitHub", ""], ["Set up", ""],
      ["Enter: go ahead", "1"], ["[https://b.example.org]", "c.example.org"], ["Enter: go ahead", ""],
    ]);
    await runWizard(deps({ io: s.io }));
    expect(s.left).toEqual([]);
    expect(parseEnvFile(readFileSync("quarterstack.env", "utf8"))).toMatchObject({ QS_PUBLIC_URL: "https://c.example.org", DATABASE_URL: LINK });
    expect(s.text()).not.toContain("geheim");
  });

  it("tries the database at once and keeps the link for the next try", async () => {
    const tried: string[] = [];
    const s = terminal([["run", "2"], ["address", ""], ["data be stored", "2"], ["Link", "ep-1.example.org"], ["(hidden)", LINK], ["What now", "1"], ["as before", ""], ["What now", "2"], ["GitHub", ""], ["Set up", ""], ["Enter: go ahead", ""]]);
    await runWizard(deps({ io: s.io, tryDatabase: async (u) => (tried.push(u), "password authentication failed") }));
    expect(s.left).toEqual([]);
    expect(s.text()).toContain("That is no such link");
    expect(tried).toEqual([LINK, LINK]);
  });
});

it("without an instance in the current folder, everything goes into the one folder, ready for Docker", async () => {
  const go = (answers: Script) => {
    const s = terminal([["run", "2"], ...answers, ["data be stored", "1"], ["GitHub", ""], ["Set up", ""], ["Enter: go ahead", ""]]);
    return runWizard(deps({ io: s.io, envFile: undefined })).then(() => (expect(s.left).toEqual([]), s.text()));
  };
  const text = await go([["address", ""]]);
  const file = join(dir, "Quarterstack", "localhost", "compose.yaml");
  expect(text).toContain(`cd "${join(dir, "Quarterstack", "localhost")}"`);
  const read = () => (parse(readFileSync(file, "utf8")) as any).services;
  const first = read().quarterstack;
  expect(first).toMatchObject({ image: "ghcr.io/emeinardus/quarterstack:edge", ports: ["127.0.0.1:8080:8080"], environment: { DATABASE_URL: "sqlite:///data/quarterstack.db", QS_PUBLIC_URL: "http://localhost:8080" } });
  expect(statSync(file).mode & 0o777).toBe(0o600);
  await go([["address", ""]]);
  expect(read().quarterstack.environment.ENCRYPTION_KEY).toBe(first.environment.ENCRYPTION_KEY); // a second run keeps the data readable
  await go([["address", "deck.example.org"], ["already a web server", "1"]]);
  expect(Object.keys((parse(readFileSync(join(dir, "Quarterstack", "deck.example.org", "compose.yaml"), "utf8")) as any).services)).toEqual(["quarterstack", "caddy"]);
  expect(readdirSync(dir)).toEqual(["Quarterstack"]);
});

it("keeps the wizard in the folder, with something to double-click", () => {
  const script = join(dir, "qs.cjs");
  writeFileSync(script, "// wizard");
  const folder = join(dir, "Quarterstack");
  expect(keepWizard(folder, join(dir, "main.js"))).toBeNull();
  expect(keepWizard(folder, script, "win32")).toBe(join(folder, "Quarterstack Setup.cmd"));
  expect(readFileSync(join(folder, "Quarterstack Setup.cmd"), "utf8")).toContain("node qs.cjs setup\r\n");
  expect(keepWizard(folder, join(folder, "qs.cjs"), "darwin")).toContain(".command"); // started from there: nothing to copy
  expect(readFileSync(join(folder, "qs.cjs"), "utf8")).toBe("// wizard");
});

it("asks for the language first, English unless chosen otherwise", async () => {
  const ask = (...typed: string[]) => askLanguage(terminal(typed.map((x) => ["Enter: English", x])).io);
  expect(await ask("")).toBe("en");
  expect(await ask("fr", "2")).toBe("de");
  const picked: number[] = [];
  const menu = { ...terminal([]).io, select: async (entries: { label: string }[], at: number) => (picked.push(at), entries.findIndex((e) => e.label === "Deutsch")) };
  expect(await askLanguage(menu)).toBe("de");
  expect(picked).toEqual([0]); // English is preselected
});

describe("how it looks", () => {
  it("colours by meaning and keeps the text", () => {
    const c = colors(true);
    // eslint-disable-next-line no-control-regex
    const bare = (s: string) => s.replace(/\x1b\[[\d;]*m/g, "");
    for (const line of ["✓ Done: https://a.b/c", "  ✗ no", "! careful", "1. Open https://a.b and", "  Name:   deck-api", "[https://a.b] > ", "• x"]) expect(bare(paint(line, c)), line).toBe(line);
    expect(bare(paint("[Y/n] > ", c, "prompt"))).toBe("[Y/n] ❯ ");
    expect(paint("✗ no", c)).not.toBe(paint("✓ no", c));
    expect(paint("plain https://a.b", colors(false))).toBe("plain https://a.b");
    expect(large("Hi", 80)).toEqual(["", "█▄▄█ █", "█  █ █"].map((l) => l || expect.any(String)));
    expect(large("Überblick", 80)).toHaveLength(3);
    expect(large("100 %", 80)).toBeNull(); // no such letters: bold text instead
    expect(large("Zusammenfassung", 40)).toBeNull();
    expect(fit("• one two three", 9)).toBe("• one two\n  three");
    expect(wrap("one two three four", 9)).toEqual(["one two", "three", "four"]);
  });
});

it("writes only a file for people who deploy themselves, and says what a function needs", async () => {
  const s = terminal([["run", "3"], ["address", "deck.example.org"], ["host the web app separately", "y"], ["Address of the backend", ""], ["function", "y"], ["data be stored", "1"], ["Link", LINK], ["GitHub", ""], ["Set up", ""], ["Enter: go ahead", ""]]);
  await runWizard(deps({ io: s.io }));
  const env = parseEnvFile(readFileSync("quarterstack.platform.env", "utf8"));
  expect(env).toMatchObject({ QS_API_URL: "https://deck-api.example.org/api", CORS_ORIGINS: "https://deck.example.org", SCHEDULER: "off" });
  expect(env.CRON_SECRET!.length).toBeGreaterThanOrEqual(24);
  expect(env.DATABASE_URL).toContain("ep-cold-hill-1-pooler."); // many short connections
  expect(s.text()).toContain("https://deck-api.example.org/api/v1/internal/digest/run");
});

describe("qs setup online", () => {
  const G = "https://api.github.com";
  const V = "https://api.vercel.com";
  const R = `${G}/repos/me/instance`;

  /** GitHub with one user, a private Quarterstack and an empty account; Vercel with two teams. */
  function services(over: Record<string, Reply> = {}) {
    const box = nacl.box.keyPair();
    const secrets: Record<string, string> = {};
    const files: Record<string, string> = {};
    const order: string[] = [];
    let created = false;
    let run = 0;
    const w = web({
      [`GET ${G}/user`]: [200, { login: "me" }, { "x-oauth-scopes": "repo, workflow, gist" }],
      [`GET ${R}`]: () => (created ? { default_branch: "main" } : [404, {}]),
      [`GET ${R}/contents/`]: (_b: unknown, _h: unknown, u: URL) => {
        const text = files[u.pathname.split("/contents/")[1]!];
        return text === undefined ? [404, {}] : { sha: "s", content: Buffer.from(text).toString("base64") };
      },
      [`GET ${G}/repos/emeinardus/quarterstack`]: (_b: unknown, h: Record<string, string>) => (h.authorization ? {} : [404, {}]),
      [`GET ${G}/repos/emeinardus/quarterstack/releases`]: (_b: unknown, h: Record<string, string>) => (h.authorization === "Bearer readtoken" ? { filter: undefined } && [200, []] : [404, {}]),
      [`POST ${G}/user/repos`]: () => ((created = true), [201, {}]),
      [`GET ${R}/actions/secrets/public-key`]: { key: Buffer.from(box.publicKey).toString("base64"), key_id: "k" },
      [`GET ${R}/actions/secrets?`]: () => ({ secrets: Object.keys(secrets).map((name) => ({ name })) }),
      [`PUT ${R}/actions/secrets/`]: (b: any, _h: unknown, u: URL) => {
        const sealed = Buffer.from(b.encrypted_value, "base64");
        const epk = sealed.subarray(0, 32);
        secrets[u.pathname.split("/").at(-1)!] = new TextDecoder().decode(nacl.box.open(sealed.subarray(32), blake2b(Buffer.concat([epk, box.publicKey]), undefined, 24), epk, box.secretKey)!);
        return [201, null];
      },
      [`PUT ${R}/actions/permissions/workflow`]: [200, {}],
      [`PUT ${R}/contents/`]: (b: any, _h: unknown, u: URL) => {
        const path = u.pathname.split("/contents/")[1]!;
        files[path] = Buffer.from(b.content, "base64").toString();
        order.push(path);
        if (path === "quarterstack.yaml") run++;
        return {};
      },
      [`POST ${R}/actions/workflows/deploy.yml/dispatches`]: () => (run++, [200, null]),
      [`GET ${R}/actions/workflows/deploy.yml/runs`]: () => ({ workflow_runs: run ? [{ id: run, status: "completed", conclusion: "success", html_url: "https://run" }] : [] }),
      [`GET ${R}/actions/runs/`]: { jobs: [{ id: 5 }] },
      [`GET ${R}/check-runs/5/annotations`]: () => [200, run === 1 ? [{ annotation_level: "warning", message: "Create this DNS record at the provider of your domain: CNAME  deck-api.example.org  →  cname.vercel-dns.com" }] : []],
      [`GET ${V}/v2/user`]: (_b: unknown, h: Record<string, string>) => (h.authorization === "Bearer vt" ? { user: { username: "me", version: "northstar" } } : [403, {}]),
      [`GET ${V}/v2/teams`]: (_b: unknown, h: Record<string, string>) => (h.authorization === "Bearer vt" ? { teams: [{ id: "team_1", name: "Private" }, { id: "team_2", name: "Club" }] } : [403, {}]),
      [`GET ${V}/v9/projects/quarterstack`]: [404, {}],
      [`GET ${V}/v9/projects/quarterstack-api`]: { link: { type: "github" } },
      ...over,
    });
    return { ...w, secrets, files, order, runs: () => run };
  }

  /** A web space like a real one: system folders, other websites, and no folder for the new address at first. */
  function webspace() {
    const tree: Record<string, string[]> = {
      ".": ["bin", "etc", "logs", "tmp", ".ssh", "shop.example.net", "example.org", "hosting1.netcup.net"],
      "shop.example.net": ["httpdocs"], "shop.example.net/httpdocs": ["index.php", ".htaccess"],
      "example.org": ["index.html"], "hosting1.netcup.net": ["httpdocs"], "hosting1.netcup.net/httpdocs": [],
    };
    const ssh: SshTools = {
      readHostKey: async () => `SHA256:${"a".repeat(43)}`,
      run: async () => "2.40.0",
      openWebspace: async (spec, s) => {
        if (s.FRONTEND_PASSWORD !== "pw") throw new DeployError(`does not accept the user name ${spec.user as string}`);
        if (spec.user === "ftponly" && spec.type === "sftp") throw new DeployError("does not accept the user name");
        return { list: async (f = ".") => tree[f] ?? [], close: async () => {} };
      },
    };
    return { ssh, tree };
  }

  const start: Script = [["run", "1"], ["What you need", ""], ["GitHub account me", ""], ["Name of the repository", "instance"], ["may read emeinardus/quarterstack", "readtoken"]];
  const vercel: Script = [["Where should the backend run", "2"], ["Vercel token", "vt"], ["In which Vercel account", "1"], ["Name of the Vercel project", ""], ["Where should it run", ""]];
  const gh = { token: () => "ght", addRights: () => false };

  it("backend on Vercel, web app on web space, step by step to the running address", async () => {
    const s = services();
    const { ssh, tree } = webspace();
    const io = terminal([
      ["run", "1"], ["What you need", ""], ["GitHub account me", ""], ["Name of the repository", "instance"], ["may read emeinardus/quarterstack", "wrong"], ["cannot read", "readtoken"],
      ["Where should the backend run", "2"], ["Vercel token", "nope"], ["does not accept", "vt"], ["In which Vercel account", "1"], ["Name of the Vercel project", "quarterstack-api"], ["belongs to something else", ""], ["Where should it run", ""],
      ["Where should the web app be", "2"], ["Under which address", "hosting1.netcup.net"], ["belongs to the hosting company", "deck.example.org"], ["Address of the backend", "api.vercel.app"], ["belongs to the hosting company", ""],
      ["Server of the web space", "46.0.0.1"], ["User name", "me"], ["Password", "wrong"], ["[46.0.0.1]", ""], ["[me]", ""], ["Password", "pw"],
      ["There is no folder named deck.example.org", "1"], ["Which folder belongs", ""],
      ["Where should the data be stored", "1"], ["Link of the database", `psql '${LINK}'`],
      ["Connect GitHub now", "2"], ["Client ID", "Ov23liABCDEFG"], ["Client secret", "csecret"], ["also want to sign in with GitHub", ""], ["Set up some of it", ""],
      ["Enter: go ahead", ""], ["Enter: done, check again", ""],
    ]);
    const real = ssh.openWebspace;
    let looks = 0;
    ssh.openWebspace = async (...a) => {
      const space = await real(...a);
      return { ...space, list: async (f = ".") => { if (f === "." && ++looks === 2) Object.assign(tree, { "deck.example.org": [], ".": [...tree["."]!, "deck.example.org"] }); return space.list(f); } };
    };
    await runWizard(deps({ io: io.io, fetch: s.fetch, gh, ssh }));
    expect(io.left).toEqual([]);

    expect(s.order.at(-1)).toBe("quarterstack.yaml");
    const spec = parseSpec(s.files["quarterstack.yaml"]!);
    expect(spec).toMatchObject({
      version: "edge",
      frontend: { type: "sftp", url: "https://deck.example.org", host: "46.0.0.1", path: "deck.example.org", replace: false },
      backend: { type: "vercel", url: "https://deck-api.example.org", project: "quarterstack", team: "team_1", region: "fra1" },
    });
    expect(s.secrets).toMatchObject({ FRONTEND_PASSWORD: "pw", VERCEL_TOKEN: "vt", QUARTERSTACK_TOKEN: "readtoken", QS_GITHUB_CLIENT_SECRET: "csecret" });
    expect(s.secrets.DATABASE_URL).toContain("-pooler.");
    expect(checkEnv(backendEnv(spec, s.secrets), new Set())).toEqual([]);

    const text = io.text();
    expect(text).toContain("Name:   deck-api");
    expect(text).toContain("Target: cname.vercel-dns.com");
    expect(text).toContain("Open https://deck.example.org and create your account");
    expect(s.runs()).toBe(2);
    // System folders and secrets stay out of sight; the code is in a private file, not on the screen.
    expect(text).not.toMatch(/\) (bin|etc|logs)/);
    const keys = readFileSync("Quarterstack/instance/keys.txt", "utf8");
    expect(keys).toContain(firstAccountCode(s.secrets.SESSION_SECRET!));
    expect(text).not.toContain(firstAccountCode(s.secrets.SESSION_SECRET!));
    for (const secret of ["csecret", "readtoken", "geheim", s.secrets.ENCRYPTION_KEY!]) expect(text + Object.values(s.files).join()).not.toContain(secret);
  });

  it("finds FTP over TLS by itself when the user has no SFTP", async () => {
    const s = services();
    const io = terminal([...start, ...vercel, ["web app be", "2"], ["Under which address", "example.org"], ["Address of the backend", ""], ["Server", "ftp.host.net"], ["User name", "ftponly"], ["Password", "pw"], ["Which folder", ""], ["is not empty: index.html", "y"], ["data be stored", "1"], ["Link", LINK], ["GitHub", ""], ["Set up", ""], ["Enter: go ahead", ""], ["check again", "2"]]);
    await runWizard(deps({ io: io.io, fetch: s.fetch, gh, ssh: webspace().ssh }));
    expect(io.left).toEqual([]);
    expect(parseSpec(s.files["quarterstack.yaml"]!)).toMatchObject({ frontend: { type: "ftps", path: "example.org", replace: true }, backend: { url: "https://api.example.org" } });
    expect(io.text()).toContain("FTP over TLS");
  });

  it("gets the missing right for workflows before anything else is asked", async () => {
    let scopes = "repo, gist";
    const s = services({ [`GET ${G}/user`]: () => [200, { login: "me" }, { "x-oauth-scopes": scopes }] });
    const io = terminal([["run", "1"], ["What you need", ""], ["GitHub account me", ""], ["One right is still missing: workflow", ""], ["Name of the repository", "<"]]);
    const asked: string[][] = [];
    await expect(runWizard(deps({ io: io.io, fetch: s.fetch, gh: { token: () => "ght", addRights: (_i, r) => (asked.push(r), (scopes = "repo, workflow"), true) } }))).rejects.toThrow("unexpected question");
    expect(asked).toEqual([["workflow"]]);
  });

  it("leads away from GitHub Pages when it cannot work, and back again from a wrong choice", async () => {
    const s = services();
    const io = terminal([...start, ...vercel, ["web app be", "3"], ["only under one of these conditions", "3"], ["web app be", "1"], ["free name below vercel.app", "my-deck.vercel.app"], ["data be stored", "1"], ["Link", LINK], ["GitHub", ""], ["Set up", ""], ["Enter: go ahead", ""], ["check again", ""]]);
    await runWizard(deps({ io: io.io, fetch: s.fetch, gh }));
    expect(io.left).toEqual([]);
    const spec = parseSpec(s.files["quarterstack.yaml"]!);
    expect([spec.frontend.type, spec.frontend.url, spec.backend.url]).toEqual(["backend", "https://my-deck.vercel.app", "https://my-deck.vercel.app"]);
  });

  it("keeps every answer when GitHub refuses something, and tries again with the same keys", async () => {
    let refuse = true;
    const s = services();
    const fetch: Fetch = async (url, init) => (refuse && init?.method === "PUT" && url.includes("/contents/.github/workflows") ? ((refuse = false), { ok: false, status: 404, headers: { get: () => null }, json: async () => ({ message: "Not Found" }), text: async () => "" }) : s.fetch(url, init));
    const io = terminal([...start, ["backend run", "1"], ["Address of the server", "1.2.3.4"], ["User name for SSH", ""], ["How should your repository", ""], ["authorized_keys", ""], ["web server such as nginx", "1"], ["Token for the image", "it"], ["web app be", "1"], ["Under which address", "deck.example.org"], ["data be stored", "1"], ["GitHub", ""], ["Set up", ""], ["Enter: go ahead", ""], ["Your answers are kept", ""], ["check again", "2"]]);
    await runWizard(deps({ io: io.io, fetch, gh, ssh: webspace().ssh }));
    expect(io.left).toEqual([]);
    expect(parseSpec(s.files["quarterstack.yaml"]!)).toMatchObject({ frontend: { type: "backend" }, backend: { type: "server", host: "1.2.3.4", user: "root", https: "caddy" } });
    expect(s.secrets).toMatchObject({ DATABASE_URL: "sqlite:///data/quarterstack.db", REGISTRY_TOKEN: "it" });
    expect(s.secrets.BACKEND_SSH_KEY).toContain("PRIVATE KEY");
    expect(s.secrets).not.toHaveProperty("CRON_SECRET");
    expect(Object.keys(s.files)).not.toContain(".github/workflows/jobs.yml");
    expect(readFileSync("Quarterstack/instance/keys.txt", "utf8")).toContain(s.secrets.ENCRYPTION_KEY!);
  });

  it("shows why a deployment failed and lets one answer be changed", async () => {
    let conclusion = "failure";
    const s = services();
    const fetch: Fetch = async (url, init) => {
      const res = await s.fetch(url, init);
      if (url.includes("/runs?")) return { ...res, json: async () => ({ workflow_runs: (((await res.json()) as any).workflow_runs as object[]).map((r) => ({ ...r, conclusion })) }) };
      if (url.includes("/annotations") && conclusion === "failure") return { ...res, json: async () => [{ annotation_level: "failure", message: "Vercel could not build" }, { annotation_level: "failure", message: "Process completed with exit code 1." }] };
      return res;
    };
    const io = terminal([...start, ...vercel, ["web app be", "1"], ["Under which address", "deck.example.org"], ["data be stored", "1"], ["Link", LINK], ["GitHub", ""], ["Set up", ""], ["Enter: go ahead", ""], ["Vercel could not build", "2"], ["Enter: go ahead", "3"], ["web app be", ""], ["[https://deck.example.org]", "new.example.org"], ["Enter: go ahead", ""]]);
    const line = io.io.line;
    io.io.line = (p) => (p.includes("change my answers") && (conclusion = "success"), line(p));
    await runWizard(deps({ io: io.io, fetch, gh }));
    expect(io.left).toEqual([]);
    expect(io.text()).not.toContain("exit code 1");
    expect(parseSpec(s.files["quarterstack.yaml"]!).frontend.url).toBe("https://new.example.org");
  });

  it("uploads the web app from here when GitHub does not reach the web space", async () => {
    const s = services();
    const fetch: Fetch = async (url, init) => {
      const res = await s.fetch(url, init);
      if (url.includes("/runs?")) return { ...res, json: async () => ({ workflow_runs: (((await res.json()) as any).workflow_runs as object[]).map((r) => ({ ...r, conclusion: "failure" })) }) };
      if (url.includes("/annotations")) return { ...res, json: async () => [{ annotation_level: "failure", message: "Connecting to 46.0.0.1:22 failed: Timed out while waiting for handshake" }, { annotation_level: "warning", message: "Create this DNS record at the provider of your domain: CNAME  api.example.org  →  cname.vercel-dns.com" }] };
      return res;
    };
    const io = terminal([...start, ...vercel, ["web app be", "2"], ["Under which address", "example.org"], ["Address of the backend", ""], ["Server", "46.0.0.1"], ["User name", "me"], ["Password", "pw"], ["Which folder", ""], ["is not empty: index.html", "y"], ["data be stored", "1"], ["Link", LINK], ["GitHub", ""], ["Set up", ""], ["Enter: go ahead", ""], ["The backend is done", "3"]]);
    const uploaded: unknown[] = [];
    await runWizard(deps({ io: io.io, fetch, gh, ssh: webspace().ssh, uploadHere: async (o, out) => (uploaded.push(o.frontend.type, o.secrets.FRONTEND_PASSWORD), out("Web app: 40 files uploaded.")) }));
    expect(io.left).toEqual([]);
    expect(uploaded).toEqual(["sftp", "pw"]);
    expect(io.text()).toContain("✓ Web app: 40 files uploaded.");
    expect(io.text().match(/Name: {3}api/g)).toHaveLength(2); // the task is named with the failure and at the end
    expect(io.text()).toContain("Open https://example.org and create your account");
  });

  it("asks what to do with a database that belongs to a Quarterstack already", async () => {
    const key = Buffer.alloc(32, 9).toString("base64");
    const run = async (rest: Script) => {
      const s = services();
      const io = terminal([...start, ...vercel, ["web app be", "1"], ["Under which address", "deck.example.org"], ["data be stored", "1"], ["Link", LINK], ...rest, ["GitHub", ""], ["Set up", ""], ["Enter: go ahead", ""], ["check again", ""]]);
      await runWizard(deps({ io: io.io, fetch: s.fetch, gh, holdsInstance: async (u) => u.includes("cold-hill") }));
      expect(io.left).toEqual([]);
      return { s, text: io.text() };
    };
    const kept = await run([["already belongs to a Quarterstack", "2"], ["Former encryption key", "short"], ["no such key", key]]);
    expect(kept.s.secrets.QS_ENCRYPTION_KEY ?? kept.s.secrets.ENCRYPTION_KEY).toBe(key);
    expect(kept.text).toContain("sign in as before");
    const other = await run([["already belongs to a Quarterstack", "1"], ["data be stored", "1"], ["Link", LINK.replace("cold", "warm")]]);
    expect(other.s.secrets.DATABASE_URL).toContain("warm-hill");
    expect(other.text).toContain("create your account");
  });

  it("speaks German", async () => {
    setLang("de");
    const s = services();
    const io = terminal([["Wie soll Quarterstack laufen", "1"], ["Webspace sollte schon existieren", ""], ["GitHub-Account me", "j"], ["Name des Repositorys", "zurück"], ["GitHub-Account me", "x"], ["mit j oder n", ""], ["Name des Repositorys", "<"]]);
    await expect(runWizard(deps({ io: io.io, fetch: s.fetch, gh }))).rejects.toThrow("Deinen GitHub-Account");
  });
});
