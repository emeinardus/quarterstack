import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseEnvFile } from "@quarterdeck/config";
import { firstAccountCode } from "@quarterdeck/core";
import { runWizard } from "../src/setup/wizard";
import { TARGETS, DATABASES } from "../src/setup/registry";
import type { Fetch, Prompt } from "../src/setup/types";

/** Answers questions in order; fails loudly when the wizard asks something unexpected. */
function scripted(answers: (string | boolean)[]) {
  const out: string[] = [];
  const asked: string[] = [];
  const next = (q: string) => {
    asked.push(q);
    if (answers.length === 0) throw new Error(`unexpected question: ${q}`);
    return answers.shift()!;
  };
  const prompt: Prompt = {
    out: (l) => out.push(l),
    ask: async (q, def) => {
      const a = next(q) as string;
      return a === "" ? def ?? "" : a;
    },
    secret: async (q) => next(q) as string,
    choose: async (q, options) => {
      const a = next(q);
      if (!options.some((o) => o.value === a)) throw new Error(`not offered: ${a}`);
      return a as never;
    },
    confirm: async (q) => next(q) as boolean,
  };
  return { prompt, out, asked, left: answers };
}

function fakeFetch(routes: Record<string, (body: any) => [number, unknown]>) {
  const calls: { method: string; url: string; body: any; auth?: string }[] = [];
  const fetch: Fetch = async (url, init = {}) => {
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body, auth: init.headers?.authorization });
    const key = Object.keys(routes).find((k) => `${method} ${url}`.startsWith(k));
    const [status, json] = key ? routes[key]!(body) : [404, { error: { message: "not found" } }];
    return { ok: status < 400, status, json: async () => json, text: async () => JSON.stringify(json) };
  };
  return { fetch, calls };
}

const dir = () => mkdtempSync(join(tmpdir(), "qd-wiz-"));

describe("qd setup wizard", () => {
  it("offers every target and database without preselecting a provider", () => {
    expect(TARGETS.map((t) => t.id)).toEqual(["server", "platform", "repository", "vercel"]);
    expect(DATABASES.map((d) => d.id)).toEqual(["sqlite", "postgres", "neon"]);
  });

  it("own server with SQLite writes a private quarterdeck.env", async () => {
    const envFile = join(dir(), "quarterdeck.env");
    const s = scripted(["server", "sqlite", "/data/q.db", true, "", true, false, false, false, "log", false, true]);
    const r = await runWizard({ prompt: s.prompt, fetch: fakeFetch({}).fetch, envFile });
    expect(s.left).toEqual([]);
    const file = readFileSync(envFile, "utf8");
    expect(statSync(envFile).mode & 0o777).toBe(0o600);
    expect(file).toMatch(/^DATABASE_URL=sqlite:\/\/\/data\/q.db$/m);
    expect(file).toMatch(/^QD_PUBLIC_URL=http:\/\/localhost:8080$/m);
    expect(file).toMatch(/^AUTH_METHODS=local$/m);
    expect(file).toMatch(/^SESSION_SECRET=.{40,}$/m);
    expect(file).not.toMatch(/GITHUB_WEBHOOK_SECRET/);
    expect(r.values.CORS_ORIGINS).toBeUndefined();
    expect(s.out.join("\n")).toContain(firstAccountCode(r.values.SESSION_SECRET!));
  });

  it("push: generates the keys and keeps the private one out of the summary", async () => {
    const envFile = join(dir(), "quarterdeck.env");
    const s = scripted(["server", "sqlite", "/data/q.db", true, "", true, false, false, true, "mailto:me@example.org", "smtp", "smtp://u:secretpw@mail.example.org:587", "qd@example.org", true, "local", "claude-token-secret", true]);
    const r = await runWizard({ prompt: s.prompt, fetch: fakeFetch({}).fetch, envFile });
    expect(s.left).toEqual([]);
    const file = readFileSync(envFile, "utf8");
    expect(file).toMatch(/^WEB_PUSH=on$/m);
    expect(file).toMatch(/^VAPID_PUBLIC_KEY=[A-Za-z0-9_-]{87}$/m);
    expect(file).toMatch(/^VAPID_PRIVATE_KEY=[A-Za-z0-9_-]{43}$/m);
    expect(file).toMatch(/^VAPID_SUBJECT=mailto:me@example.org$/m);
    expect(s.out.join("\n")).not.toContain(r.values.VAPID_PRIVATE_KEY);
  });

  it("does not offer SQLite on serverless targets", async () => {
    const s = scripted(["platform", "", "sqlite"]);
    await expect(runWizard({ prompt: s.prompt, fetch: fakeFetch({}).fetch, envFile: join(dir(), "q.env") })).rejects.toThrow("not offered: sqlite");
  });

  it("Vercel + Neon: creates the database, the project, sets variables and deploys", async () => {
    const f = fakeFetch({
      "POST https://console.neon.tech/api/v2/projects": () => [201, {
        project: { id: "p-1" },
        connection_uris: [{ connection_uri: "postgresql://u:pw@ep-x.eu.aws.neon.tech/neondb?sslmode=require", connection_parameters: { host: "ep-x.eu.aws.neon.tech", pooler_host: "ep-x-pooler.eu.aws.neon.tech" } }],
      }],
      "GET https://api.vercel.com/v9/projects/my-api": () => [404, { error: { message: "not found" } }],
      "POST https://api.vercel.com/v11/projects": (b) => [200, { id: "prj_1", name: b.name, link: { repoId: 42 } }],
      "POST https://api.vercel.com/v10/projects/prj_1/env": () => [201, { created: [] }],
      "POST https://api.vercel.com/v13/deployments": () => [200, { url: "my-api-abc.vercel.app" }],
    });
    const s = scripted([
      "vercel", "vtoken", "", "my-api", "someone/quarterdeck", "", "fra1",
      "neon", "ntoken", "", "aws-eu-central-1",
      "https://app.example.org", "",
      true, false, false, false,
      "log",
      true,
    ]);
    const r = await runWizard({ prompt: s.prompt, fetch: f.fetch, envFile: join(dir(), "q.env") });
    expect(s.left).toEqual([]);
    expect(r.values.DATABASE_URL).toContain("ep-x-pooler.eu.aws.neon.tech");
    expect(r.values).toMatchObject({ QD_PUBLIC_URL: "https://app.example.org", QD_API_URL: "https://my-api.vercel.app/api", CORS_ORIGINS: "https://app.example.org" });

    const create = f.calls.find((c) => c.url.includes("/v11/projects"))!;
    expect(create.body).toMatchObject({ name: "my-api", rootDirectory: "deploy/vercel", framework: null, serverlessFunctionRegion: "fra1", gitRepository: { repo: "someone/quarterdeck" } });
    expect(create.auth).toBe("Bearer vtoken");
    const env = f.calls.find((c) => c.url.includes("/env"))!;
    expect(env.url).toContain("upsert=true");
    const byKey = Object.fromEntries(env.body.map((e: any) => [e.key, e]));
    expect(byKey.DATABASE_URL.type).toBe("sensitive");
    expect(byKey.SESSION_SECRET.type).toBe("sensitive");
    expect(byKey.QD_PUBLIC_URL.type).toBe("encrypted");
    // Previews are built from unreviewed code: they must not get the production database and keys.
    for (const e of env.body) expect(e.target, e.key).toEqual(["production"]);
    const deploy = f.calls.find((c) => c.url.includes("/v13/deployments"))!;
    expect(deploy.body.gitSource).toEqual({ type: "github", repoId: 42, ref: "main" });
    // nothing is sent before the summary was confirmed: the last answer was the confirmation
    expect(s.out.join("\n")).not.toContain("vtoken");
  });

  it("run again on the same server keeps the instance's own keys and leaves a backup", async () => {
    const envFile = join(dir(), "quarterdeck.env");
    const answers = ["server", "sqlite", "", true, "", true, false, false, true, "", "log", false, true];
    const go = async () => {
      const s = scripted([...answers]);
      await runWizard({ prompt: s.prompt, fetch: fakeFetch({}).fetch, envFile });
      expect(s.left).toEqual([]);
      return { file: parseEnvFile(readFileSync(envFile, "utf8")), out: s.out.join("\n") };
    };
    const first = await go();
    expect(first.file.DATABASE_URL).toBe(`sqlite://${dirname(envFile)}/quarterdeck.db`);
    expect(first.out).not.toContain("set up already");
    const second = await go();
    for (const k of ["SESSION_SECRET", "ENCRYPTION_KEY", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"]) expect(second.file[k], k).toBe(first.file[k]);
    expect(second.out).toContain("set up already");
    expect(parseEnvFile(readFileSync(`${envFile}.bak`, "utf8"))).toEqual(first.file);
  });

  it("a Vercel project that exists keeps its keys; the wizard switches the scheduler off", async () => {
    const run = async (envs: object[]) => {
      const f = fakeFetch({
        "GET https://api.vercel.com/v9/projects/my-api": () => [200, { id: "prj_1" }],
        "PATCH https://api.vercel.com/v9/projects/my-api": () => [200, { id: "prj_1" }],
        "GET https://api.vercel.com/v10/projects/prj_1/env": () => [200, { envs }],
        "POST https://api.vercel.com/v10/projects/prj_1/env": () => [201, {}],
      });
      const s = scripted(["vercel", "vtoken", "", "my-api", "someone/quarterdeck", "", "", "postgres", "postgres://u:p@h/db", "https://my-web.vercel.app", "", true, false, false, false, "log", true]);
      const r = await runWizard({ prompt: s.prompt, fetch: f.fetch, envFile: join(dir(), "q.env") });
      return { sent: Object.fromEntries(f.calls.find((c) => c.method === "POST")!.body.map((e: any) => [e.key, e.value])), out: s.out.join("\n"), r };
    };
    const fresh = await run([{ key: "SESSION_SECRET", target: ["preview"] }]);
    expect(fresh.sent.SCHEDULER).toBe("off");
    expect(fresh.sent.CRON_SECRET.length).toBeGreaterThanOrEqual(24);
    expect(fresh.out).toContain("https://my-api.vercel.app/api/v1/internal/digest/run");
    expect(fresh.out).toContain(fresh.sent.CRON_SECRET);
    expect(fresh.out).toContain("count as different websites"); // two names under vercel.app
    const again = await run(["SESSION_SECRET", "ENCRYPTION_KEY", "CRON_SECRET"].map((key) => ({ key, target: ["production"] })));
    for (const k of ["SESSION_SECRET", "ENCRYPTION_KEY", "CRON_SECRET"]) expect(again.sent).not.toHaveProperty(k);
    expect(again.sent.QD_PUBLIC_URL).toBe("https://my-web.vercel.app");
    expect(again.out).toContain("same as before");
  });

  it("asks again for an address that is none, and completes the API address", async () => {
    const s = scripted(["server", "sqlite", "/data/q.db", false, "app.example.org", "https://app.example.org/", "https://api.example.org", true, false, false, false, "log", false, true]);
    const r = await runWizard({ prompt: s.prompt, fetch: fakeFetch({}).fetch, envFile: join(dir(), "q.env") });
    expect(s.left).toEqual([]);
    expect(r.values).toMatchObject({ QD_PUBLIC_URL: "https://app.example.org", QD_API_URL: "https://api.example.org/api" });
    expect(s.out.join("\n")).toContain('"app.example.org" is not an address');
  });

  it("one address for app and API needs no API address, whatever the platform calls the backend", async () => {
    const s = scripted(["platform", "https://x.run.example", "postgres", "postgres://u:p@h/db", true, "https://qd.example.org", true, false, false, false, "log", true]);
    const r = await runWizard({ prompt: s.prompt, fetch: fakeFetch({}).fetch, envFile: join(dir(), "q.env") });
    expect(r.values.QD_API_URL).toBeUndefined();
    expect(r.values.SCHEDULER).toBeUndefined();
  });

  it("asks before applying and changes nothing on no", async () => {
    const f = fakeFetch({});
    const s = scripted(["platform", "https://api.example.org", "postgres", "postgres://u:p@h/db", true, "https://qd.example.org", true, false, false, false, "log", false]);
    await expect(runWizard({ prompt: s.prompt, fetch: f.fetch, envFile: join(dir(), "q.env") })).rejects.toThrow("Nothing was changed");
    expect(f.calls).toEqual([]);
  });
});
