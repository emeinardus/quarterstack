import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { generateVapidKeys, isVapidPrivateKey, isVapidPublicKey, loadConfig, parseEnvFile, updateEnvFile, generateInstanceSecrets, keepInstanceKeys, maskValue, generateSetupCode } from "../src";

const secrets = generateInstanceSecrets();
const complete = [
  "QS_PUBLIC_URL=https://qs.example.org/",
  "DATABASE_URL=sqlite:///data/quarterstack.db",
  `SESSION_SECRET=${secrets.SESSION_SECRET}`,
  `ENCRYPTION_KEY=${secrets.ENCRYPTION_KEY}`,
  "GITHUB_AUTH_MODE=oauth",
  "GITHUB_CLIENT_ID=Ov23li",
  "GITHUB_CLIENT_SECRET=shh",
  `GITHUB_WEBHOOK_SECRET=${secrets.GITHUB_WEBHOOK_SECRET}`,
].join("\n");

function load(files: Record<string, string>, env: Record<string, string> = {}) {
  return loadConfig({
    env,
    envFile: "quarterstack.env",
    fileExists: (p) => p in files,
    readFile: (p) => {
      if (!(p in files)) throw new Error("ENOENT");
      return files[p]!;
    },
  });
}

describe("env file", () => {
  it("parses quotes, comments and export", () => {
    const m = parseEnvFile('# c\nA=1\nexport B="x y"\nC=plain # trailing\nD=\'raw # kept\'\n');
    expect(m).toEqual({ A: "1", B: "x y", C: "plain", D: "raw # kept" });
  });

  it("updates keys in place and appends new ones", () => {
    const out = updateEnvFile("# head\nA=1\nB=2\n", { B: "two words", C: "3" });
    expect(out).toBe('# head\nA=1\nB="two words"\nC=3\n');
  });
});

describe("env file edge cases", () => {
  it("gives every value back as it was written", () => {
    for (const v of ["a\\nb", "a\\\\nb", 'x"y', "p\\new#1", "two\nlines", "it's", "#start", " lead", "a #b"]) expect(parseEnvFile(updateEnvFile("", { K: v })).K).toBe(v);
  });

  it("reads a comment after an empty or a quoted value as a comment", () => {
    expect(parseEnvFile('A=            # generated\nB="Q <a@b.c>"   # sender\nC=\'x\' # y\nD=a#b')).toEqual({ A: "", B: "Q <a@b.c>", C: "x", D: "a#b" });
  });

  it("the example file starts in setup mode, naming only what has to be filled in", () => {
    const r = loadConfig({ env: {}, envFile: join(__dirname, "../../../quarterstack.env.example") });
    expect(r.status === "setup" && r.missing).toEqual(["SESSION_SECRET", "ENCRYPTION_KEY"]);
    expect(r.status === "setup" && r.errors).toEqual([]);
  });
});

describe("keepInstanceKeys", () => {
  it("keeps valid keys, replaces broken ones and leaves out those set elsewhere", () => {
    const fresh = generateInstanceSecrets();
    const known = { SESSION_SECRET: secrets.SESSION_SECRET, ENCRYPTION_KEY: "short" };
    const kept = keepInstanceKeys({ ...fresh, MAIL_DRIVER: "log" }, known, ["GITHUB_WEBHOOK_SECRET", "MAIL_DRIVER"]);
    expect(kept).toEqual({ SESSION_SECRET: secrets.SESSION_SECRET, ENCRYPTION_KEY: fresh.ENCRYPTION_KEY, MAIL_DRIVER: "log" });
  });
});

describe("loadConfig", () => {
  it("returns setup mode with the missing keys when nothing is configured", () => {
    const r = load({});
    expect(r.status).toBe("setup");
    if (r.status === "setup") expect(r.missing).toContain("DATABASE_URL");
  });

  it("loads a complete file and applies defaults", () => {
    const r = load({ "quarterstack.env": complete });
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.config.QS_PUBLIC_URL).toBe("https://qs.example.org");
    expect(r.config.QUEUE_DRIVER).toBe("database");
    expect(r.config.REVIEW_RUNNER).toBe("off");
    expect(r.sources.DATABASE_URL).toBe("file");
  });

  it("lets the process environment override the file", () => {
    const r = load({ "quarterstack.env": complete }, { LOG_LEVEL: "debug" });
    expect(r.status === "ok" && r.config.LOG_LEVEL).toBe("debug");
  });

  it("reads secrets from _FILE variables and rejects double definitions", () => {
    const ok = load({ "quarterstack.env": complete.replace("GITHUB_CLIENT_SECRET=shh", ""), "/run/secrets/gh": "fromfile\n" }, { GITHUB_CLIENT_SECRET_FILE: "/run/secrets/gh" });
    expect(ok.status === "ok" && ok.config.GITHUB_CLIENT_SECRET).toBe("fromfile");
    const bad = load({ "quarterstack.env": complete, "/s": "x" }, { GITHUB_CLIENT_SECRET: "a", GITHUB_CLIENT_SECRET_FILE: "/s" });
    expect(bad.status).toBe("invalid");
  });

  it("collects all errors at once", () => {
    const r = load({ "quarterstack.env": complete.replace(/ENCRYPTION_KEY=.*/, "ENCRYPTION_KEY=short") + "\nQUEUE_DRIVER=redis\nREVIEW_RUNNER=docker" });
    expect(r.status).toBe("invalid");
    if (r.status !== "invalid") return;
    expect(r.errors.map((e) => e.key).sort()).toEqual(["CLAUDE_CODE_OAUTH_TOKEN", "ENCRYPTION_KEY", "REDIS_URL"]);
  });

  it("needs only client id and secret in GitHub App mode", () => {
    const app = complete.replace("GITHUB_AUTH_MODE=oauth", "GITHUB_AUTH_MODE=app");
    expect(load({ "quarterstack.env": app }).status).toBe("ok");
    expect(load({ "quarterstack.env": app + "\nGITHUB_APP_SLUG=a/b" }).status).toBe("invalid");
  });

  it("starts without GitHub and rejects half-configured GitHub", () => {
    const noGithub = complete.split("\n").filter((l) => !l.startsWith("GITHUB_")).join("\n");
    expect(load({ "quarterstack.env": noGithub }).status).toBe("ok");
    expect(load({ "quarterstack.env": noGithub + "\nGITHUB_CLIENT_ID=x" }).status).toBe("invalid");
  });

  it("validates sign-in methods", () => {
    const ok = load({ "quarterstack.env": complete + "\nAUTH_METHODS=local, github" });
    expect(ok.status === "ok" && ok.config.AUTH_METHODS).toEqual(["local", "github"]);
    expect(load({ "quarterstack.env": complete + "\nAUTH_METHODS=saml" }).status).toBe("invalid");
    expect(load({ "quarterstack.env": complete + "\nAUTH_METHODS=oidc" }).status).toBe("invalid");
    const oidc = load({ "quarterstack.env": complete + "\nAUTH_METHODS=oidc\nOIDC_ISSUER=https://id.example.org\nOIDC_CLIENT_ID=qs\nOIDC_CLIENT_SECRET=s" });
    expect(oidc.status).toBe("ok");
  });

  it("warns about unknown QS_ keys", () => {
    const r = load({ "quarterstack.env": complete }, { QS_PUBLC_URL: "typo" });
    expect(r.warnings[0]?.key).toBe("QS_PUBLC_URL");
  });
});

describe("secrets", () => {
  it("masks secret values and redacts URL passwords", () => {
    expect(maskValue("GITHUB_CLIENT_SECRET", "abcdef1234")).toBe("•••• 1234");
    expect(maskValue("DATABASE_URL", "postgres://u:pw@db:5432/q")).toBe("postgres://u:****@db:5432/q");
    expect(maskValue("LOG_LEVEL", "info")).toBe("info");
  });

  it("generates readable setup codes", () => {
    expect(generateSetupCode()).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  });

  it("does not call documented process variables typos, but still flags real ones", () => {
    const r = load({ "quarterstack.env": complete }, { QS_WEB_DIR: "/app/web", QS_ENV_FILE: "quarterstack.env", QS_PUBLICURL: "x" });
    expect(r.warnings.map((w) => w.key)).toEqual(["QS_PUBLICURL"]);
  });
});

describe("web push keys", () => {
  it("generates a valid, different pair each time", () => {
    const a = generateVapidKeys();
    const b = generateVapidKeys();
    expect(isVapidPublicKey(a.VAPID_PUBLIC_KEY)).toBe(true);
    expect(isVapidPrivateKey(a.VAPID_PRIVATE_KEY)).toBe(true);
    expect(a.VAPID_PRIVATE_KEY).not.toBe(b.VAPID_PRIVATE_KEY);
    expect(isVapidPublicKey(a.VAPID_PRIVATE_KEY)).toBe(false);
    expect(isVapidPrivateKey("short")).toBe(false);
  });

  it("is off by default and needs both keys when on", () => {
    expect(load({ "quarterstack.env": complete }).status).toBe("ok");
    const missing = load({ "quarterstack.env": complete + "\nWEB_PUSH=on" });
    expect(missing.status).toBe("invalid");
    const keys = generateVapidKeys();
    const ok = load({ "quarterstack.env": complete + `\nWEB_PUSH=on\nVAPID_PUBLIC_KEY=${keys.VAPID_PUBLIC_KEY}\nVAPID_PRIVATE_KEY=${keys.VAPID_PRIVATE_KEY}\nVAPID_SUBJECT=mailto:me@example.org` });
    expect(ok.status).toBe("ok");
  });

  it("rejects malformed keys and subjects", () => {
    const keys = generateVapidKeys();
    const base = complete + `\nWEB_PUSH=on\nVAPID_PUBLIC_KEY=${keys.VAPID_PUBLIC_KEY}\nVAPID_PRIVATE_KEY=${keys.VAPID_PRIVATE_KEY}`;
    expect(load({ "quarterstack.env": base + "\nVAPID_SUBJECT=ftp://x" }).status).toBe("invalid");
    expect(load({ "quarterstack.env": base.replace(keys.VAPID_PUBLIC_KEY, "nope") }).status).toBe("invalid");
    expect(load({ "quarterstack.env": base.replace(keys.VAPID_PRIVATE_KEY, "nope") }).status).toBe("invalid");
  });
});
