import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "@quarterstack/config";
import { firstAccountCode } from "@quarterstack/core";
import { createDb, migrateToLatest } from "@quarterstack/db";
import { configCheck, configInit, dbExport, dbImport, setupFromEnvironment, userFirstCode } from "../src/commands";

function io() {
  const lines: string[] = [];
  return { lines, io: { out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) } };
}

describe("qs config", () => {
  it("init creates a private file with secrets and refuses to overwrite", () => {
    const file = join(mkdtempSync(join(tmpdir(), "qs-")), "quarterstack.env");
    const a = io();
    expect(configInit(file, a.io)).toBe(0);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readFileSync(file, "utf8")).toMatch(/^ENCRYPTION_KEY=.{40,}$/m);
    expect(configInit(file, io().io)).toBe(1);
  });

  it("prints the code for the first account", () => {
    const file = join(mkdtempSync(join(tmpdir(), "qs-")), "quarterstack.env");
    const a = io();
    expect(userFirstCode(a.io, () => loadConfig({ env: {}, envFile: file }))).toBe(1);
    const SESSION_SECRET = "s".repeat(40);
    expect(userFirstCode(a.io, () => loadConfig({ env: { QS_PUBLIC_URL: "http://localhost:8080", DATABASE_URL: "sqlite::memory:", ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"), SESSION_SECRET }, envFile: file }))).toBe(0);
    expect(a.lines.join("\n")).toContain(firstAccountCode(SESSION_SECRET));
    expect(a.lines.join("\n")).not.toContain(SESSION_SECRET);
  });

  it("check lists missing values and never prints secrets", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "qs-")), "quarterstack.env");
    configInit(file, io().io);
    const a = io();
    expect(await configCheck(a.io, false, () => loadConfig({ env: {}, envFile: file }))).toBe(1);
    expect(a.lines.join("\n")).toContain("QS_PUBLIC_URL");
    const secret = /^SESSION_SECRET=(.*)$/m.exec(readFileSync(file, "utf8"))![1]!;
    expect(a.lines.join("\n")).not.toContain(secret);
  });

  it("check connects to the database", async () => {
    const dir = mkdtempSync(join(tmpdir(), "qs-"));
    const file = join(dir, "quarterstack.env");
    configInit(file, io().io);
    const env = { QS_PUBLIC_URL: "http://localhost:8080", DATABASE_URL: `sqlite://${dir}/q.db`, GITHUB_CLIENT_ID: "a", GITHUB_CLIENT_SECRET: "topsecretvalue" };
    const a = io();
    expect(await configCheck(a.io, true, () => loadConfig({ env, envFile: file }))).toBe(0);
    const out = a.lines.join("\n");
    expect(out).toMatch(/\d+ migration\(s\) pending/);
    expect(out).not.toContain("topsecretvalue");
  });
});

describe("qs db export and import", () => {
  const setup = (name: string) => {
    const dir = mkdtempSync(join(tmpdir(), "qs-"));
    const file = join(dir, "quarterstack.env");
    configInit(file, io().io);
    const env = { QS_PUBLIC_URL: "http://localhost:8080", DATABASE_URL: `sqlite://${dir}/${name}.db`, GITHUB_CLIENT_ID: "a", GITHUB_CLIENT_SECRET: "s" };
    return { dir, load: () => loadConfig({ env, envFile: file }), url: env.DATABASE_URL };
  };

  it("moves the data to another database, with a private file, and refuses a used target", async () => {
    const a = setup("a");
    const db = createDb(a.url);
    await migrateToLatest(db);
    const now = new Date().toISOString();
    await db.kysely.insertInto("users").values({ id: "u1", email: "ana@example.org", name: "Ana", role: "admin", password_hash: "x", timezone: "UTC", created_at: now, updated_at: now } as never).execute();
    await db.close();

    const out = join(a.dir, "backup.ndjson");
    const first = io();
    expect(await dbExport(first.io, out, "test", a.load)).toBe(0);
    expect(statSync(out).mode & 0o777).toBe(0o600);
    expect(await dbExport(io().io, out, "test", a.load)).toBe(1);
    expect(readFileSync(out, "utf8")).toContain("ana@example.org");

    const b = setup("b");
    const imp = io();
    expect(await dbImport(imp.io, out, b.load)).toBe(0);
    expect(imp.lines.join("\n")).toMatch(/users\s+1/);
    expect(imp.lines.join("\n")).toMatch(/ENCRYPTION_KEY differs/);
    const second = io();
    expect(await dbImport(second.io, out, b.load)).toBe(1);
    expect(second.lines.join("\n")).toMatch(/Nothing was imported: .*not empty/);
    expect(await dbImport(io().io, join(a.dir, "missing"), b.load)).toBe(1);
  });
});

describe("qs setup --non-interactive", () => {
  it("writes the values of the environment, generates and keeps the instance's keys, and refuses what would not start", () => {
    const dir = mkdtempSync(join(tmpdir(), "qs-ni-"));
    const file = join(dir, "quarterstack.env");
    const a = io();
    expect(setupFromEnvironment(file, a.io, { QS_PUBLIC_URL: "https://qs.example.org" })).toBe(1);
    expect(a.lines.join("\n")).toMatch(/DATABASE_URL\s+missing/);
    expect(existsSync(file)).toBe(false);

    const secret = join(dir, "smtp");
    writeFileSync(secret, "smtp://u:pw@mail.example.org");
    const env = { QS_PUBLIC_URL: "https://qs.example.org", DATABASE_URL: `sqlite://${dir}/q.db`, MAIL_DRIVER: "smtp", SMTP_URL_FILE: secret, PORT: "8080", PATH: "/bin" };
    expect(setupFromEnvironment(file, a.io, env)).toBe(0);
    const first = loadConfig({ env: {}, envFile: file });
    expect(first.status === "ok" && first.config).toMatchObject({ MAIL_DRIVER: "smtp", SMTP_URL: "smtp://u:pw@mail.example.org" });
    expect(readFileSync(file, "utf8")).not.toMatch(/PORT=|PATH=|u:pw/);
    expect(statSync(file).mode & 0o777).toBe(0o600);

    expect(setupFromEnvironment(file, a.io, { LOG_LEVEL: "debug", SMTP_URL: "smtp://other.example.org" })).toBe(0);
    const second = loadConfig({ env: {}, envFile: file });
    if (first.status !== "ok" || second.status !== "ok") throw new Error("not ok");
    expect(second.config).toMatchObject({ LOG_LEVEL: "debug", SMTP_URL: "smtp://other.example.org", ENCRYPTION_KEY: first.config.ENCRYPTION_KEY, SESSION_SECRET: first.config.SESSION_SECRET });
    expect(a.lines.join("\n")).not.toContain(first.config.ENCRYPTION_KEY);
  });
});
