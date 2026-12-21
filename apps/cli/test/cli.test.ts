import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "@quarterdeck/config";
import { configCheck, configInit } from "../src/commands";

function io() {
  const lines: string[] = [];
  return { lines, io: { out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) } };
}

describe("qd config", () => {
  it("init creates a private file with secrets and refuses to overwrite", () => {
    const file = join(mkdtempSync(join(tmpdir(), "qd-")), "quarterdeck.env");
    const a = io();
    expect(configInit(file, a.io)).toBe(0);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readFileSync(file, "utf8")).toMatch(/^ENCRYPTION_KEY=.{40,}$/m);
    expect(configInit(file, io().io)).toBe(1);
  });

  it("check lists missing values and never prints secrets", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "qd-")), "quarterdeck.env");
    configInit(file, io().io);
    const a = io();
    expect(await configCheck(a.io, false, () => loadConfig({ env: {}, envFile: file }))).toBe(1);
    expect(a.lines.join("\n")).toContain("QD_PUBLIC_URL");
    const secret = /^SESSION_SECRET=(.*)$/m.exec(readFileSync(file, "utf8"))![1]!;
    expect(a.lines.join("\n")).not.toContain(secret);
  });

  it("check connects to the database", async () => {
    const dir = mkdtempSync(join(tmpdir(), "qd-"));
    const file = join(dir, "quarterdeck.env");
    configInit(file, io().io);
    const env = { QD_PUBLIC_URL: "http://localhost:8080", DATABASE_URL: `sqlite://${dir}/q.db`, GITHUB_CLIENT_ID: "a", GITHUB_CLIENT_SECRET: "topsecretvalue" };
    const a = io();
    expect(await configCheck(a.io, true, () => loadConfig({ env, envFile: file }))).toBe(0);
    const out = a.lines.join("\n");
    expect(out).toMatch(/\d+ migration\(s\) pending/);
    expect(out).not.toContain("topsecretvalue");
  });
});
