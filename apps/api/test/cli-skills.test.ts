import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { login, logout, skillsCommand, type SkillsDeps } from "../../cli/src/skills";
import { agent, readyApp } from "./helpers";
import { connectAccount, skillDeps } from "./fake-git-host";

let app: INestApplication | null = null;
afterEach(async () => {
  await app?.close();
});

const md = (name: string, body = "Body") => `---\nname: ${name}\ndescription: Does ${name}\n---\n\n${body}\n`;

async function setup() {
  const { app: a } = await readyApp("open", { deps: skillDeps().deps });
  app = a;
  await a.listen(0, "127.0.0.1");
  const url = await a.getUrl();
  const me = agent(a);
  await me.register("cli@example.org");
  await me.post("/api/v1/skills/storage/repository", { connectionId: await connectAccount(a, me), name: "skills" }).expect(201);
  const { token } = (await me.post("/api/v1/tokens", { name: "cli", scope: "skills" })).body;
  const dir = mkdtempSync(join(tmpdir(), "qs-cli-"));
  const lines: string[] = [];
  const errs: string[] = [];
  const io = { out: (l: string) => lines.push(l), err: (l: string) => errs.push(l) };
  const deps: SkillsDeps = { fetch: globalThis.fetch as never, env: {}, credentialsFile: join(dir, "config", "credentials.json") };
  return { url: url.replace("[::1]", "127.0.0.1"), token, dir, io, lines, errs, deps, me };
}

describe("qs login and qs skills", () => {
  it("signs in, pushes a folder, lists, pulls it back and signs out", async () => {
    const s = await setup();
    expect(await login(s.io, ["--url", s.url, "--token", s.token], s.deps)).toBe(0);
    expect(statSync(s.deps.credentialsFile).mode & 0o777).toBe(0o600);
    expect(readFileSync(s.deps.credentialsFile, "utf8")).toContain(s.token);

    const src = join(s.dir, "src");
    mkdirSync(join(src, "scripts"), { recursive: true });
    mkdirSync(join(src, ".git"), { recursive: true });
    writeFileSync(join(src, "SKILL.md"), md("cli-skill"));
    writeFileSync(join(src, "scripts", "run.sh"), "#!/bin/sh\necho hi\n", { mode: 0o755 });
    writeFileSync(join(src, "logo.bin"), Buffer.from([0, 255, 1, 2]));
    writeFileSync(join(src, ".git", "config"), "secret");
    writeFileSync(join(src, ".env"), "TOKEN=x");
    symlinkSync("/etc/passwd", join(src, "link.txt"));

    expect(await skillsCommand(s.io, ["push", src], s.deps)).toBe(0);
    expect(s.lines.join("\n")).toContain("left out: .env (hidden)");
    expect(s.lines.join("\n")).toContain("left out: link.txt (link)");
    expect(s.lines).toContain("Created cli-skill (version 1, 3 file(s))");

    s.lines.length = 0;
    expect(await skillsCommand(s.io, ["push", src], s.deps)).toBe(0);
    expect(s.lines).toContain("cli-skill is unchanged (version 1).");
    writeFileSync(join(src, "SKILL.md"), md("cli-skill", "changed"));
    s.lines.length = 0;
    await skillsCommand(s.io, ["push", src], s.deps);
    expect(s.lines.join("\n")).toContain("Updated cli-skill to version 2");
    expect(await skillsCommand(s.io, ["push", src, "--no-replace"], s.deps)).toBe(1);
    expect(s.errs.join("\n")).toContain("already have a skill");

    s.lines.length = 0;
    await skillsCommand(s.io, ["list"], s.deps);
    expect(s.lines[0]).toMatch(/^cli-skill\s+v2\s+3 file\(s\)/);

    const out = join(s.dir, "out");
    expect(await skillsCommand(s.io, ["pull", "cli-skill", "--to", out], s.deps)).toBe(0);
    expect(readdirSync(out).sort()).toEqual(["SKILL.md", "logo.bin", "scripts"]);
    expect(readFileSync(join(out, "SKILL.md"), "utf8")).toContain("changed");
    expect([...readFileSync(join(out, "logo.bin"))]).toEqual([0, 255, 1, 2]);
    expect(statSync(join(out, "scripts", "run.sh")).mode & 0o111).toBe(0); // never executable
    expect(existsSync(join(out, ".env"))).toBe(false);

    expect(await skillsCommand(s.io, ["pull", "cli-skill", "--to", out], s.deps)).toBe(1);
    expect(s.errs.join("\n")).toContain("is not empty");
    expect(await skillsCommand(s.io, ["pull", "cli-skill", "--to", out, "--force", "--version", "1"], s.deps)).toBe(0);
    expect(readFileSync(join(out, "SKILL.md"), "utf8")).not.toContain("changed");
    expect(await skillsCommand(s.io, ["pull", "nope", "--to", join(s.dir, "x")], s.deps)).toBe(1);

    expect(logout(s.io, s.deps)).toBe(0);
    expect(existsSync(s.deps.credentialsFile)).toBe(false);
    expect(await skillsCommand(s.io, ["list"], s.deps)).toBe(1);
    expect(s.errs.join("\n")).toContain("Not signed in");
  });

  it("rejects a bad token and bad addresses without saving anything", async () => {
    const s = await setup();
    expect(await login(s.io, ["--url", s.url, "--token", "qs_pat_wrong"], s.deps)).toBe(1);
    expect(s.errs.join("\n")).toContain("Sign-in failed: 401");
    expect(await login(s.io, ["--url", "ftp://x", "--token", "t"], s.deps)).toBe(1);
    expect(await login(s.io, [], s.deps)).toBe(1);
    expect(existsSync(s.deps.credentialsFile)).toBe(false);
  });

  it("uses QS_URL and QS_TOKEN before any saved login", async () => {
    const s = await setup();
    const deps = { ...s.deps, env: { QS_URL: `${s.url}/`, QS_TOKEN: s.token } };
    expect(await skillsCommand(s.io, ["list"], deps)).toBe(0);
    expect(s.lines).toEqual(["No skills yet."]);
  });

  it("checks a folder offline and says what is wrong", async () => {
    const s = await setup();
    const bad = join(s.dir, "bad");
    mkdirSync(bad);
    writeFileSync(join(bad, "SKILL.md"), "---\nname: Bad Name\ndescription: x\n---\nSee [x](gone.md)\n");
    expect(await skillsCommand(s.io, ["check", bad], s.deps)).toBe(1);
    expect(s.lines.join("\n")).toContain("name may only contain");
    const good = join(s.dir, "good");
    mkdirSync(good);
    writeFileSync(join(good, "SKILL.md"), "---\nname: fine\ndescription: x\n---\nSee [x](gone.md)\n");
    s.lines.length = 0;
    expect(await skillsCommand(s.io, ["check", good], s.deps)).toBe(0);
    expect(s.lines.join("\n")).toContain("gone.md");
    expect(s.lines.at(-1)).toBe("✓ fine: 1 file(s), valid (1 warning(s)).");
  });

  it("refuses to write outside the folder when a server sends bad paths", async () => {
    const s = await setup();
    const evil = {
      fetch: (async (url: string) => {
        const body = url.endsWith("/skills") ? { items: [{ id: "1", name: "evil", description: "d", version: 1, fileCount: 1, totalSize: 1, updatedAt: "" }] } : { name: "evil", version: 1, files: [{ path: "../escape.txt", size: 1, encoding: "utf8", content: "x" }] };
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
      }) as never,
      env: { QS_URL: "http://example.invalid", QS_TOKEN: "t" },
      credentialsFile: s.deps.credentialsFile,
    };
    const out = join(s.dir, "dest");
    expect(await skillsCommand(s.io, ["pull", "evil", "--to", out], evil)).toBe(1);
    expect(s.errs.join("\n")).toContain("Refusing to write");
    expect(existsSync(join(s.dir, "escape.txt"))).toBe(false);
  });
});
