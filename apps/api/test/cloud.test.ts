import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { loadUsagePlugins } from "../src/usage/plugins";
import { readPath, parseMetricLines } from "../src/usage/metric-lines";
import { agent, readyApp } from "./helpers";

let server: Server;
let base: string;
let seen: { auth?: string }[] = [];
let used = 42;
beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ auth: req.headers["x-api-key"] as string | undefined });
    if (req.url === "/usage") {
      if (req.headers["x-api-key"] !== "key-123") return void res.writeHead(401).end("no");
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: { bandwidth: used, plan: "pro" }, items: [{ requests: "1500" }] }));
    } else if (req.url === "/redirect") res.writeHead(302, { location: "/usage" }).end();
    else if (req.url === "/html") res.writeHead(200, { "content-type": "text/html" }).end("<p>hi</p>");
    else res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());

let app: INestApplication | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
  seen = [];
});

const METRICS = "bw | Bandwidth | GB | data.bandwidth | 100\nreq | Requests | | items[0].requests";

async function open(config: Record<string, unknown> = { USAGE_ALLOW_PRIVATE_HOSTS: "true" }) {
  const r = await readyApp("open", { config: { CRON_SECRET: "c".repeat(30), ...config } });
  app = r.app;
  const me = agent(r.app);
  await me.register("cloud@example.org");
  return me;
}

describe("metric lines and paths", () => {
  it("parses lines and reads numbers from paths", () => {
    expect(parseMetricLines("# comment\n\nbw | Bandwidth | GB | a.b | 1,5", "path")).toEqual([{ key: "bw", label: "Bandwidth", unit: "GB", source: "a.b", limit: 1.5 }]);
    expect(() => parseMetricLines("only | three | parts", "path")).toThrow(/line 1/);
    expect(() => parseMetricLines("Bad Key | l | u | p", "path")).toThrow(/key may use/);
    expect(() => parseMetricLines("a | l | u | p\na | l | u | q", "path")).toThrow(/used twice/);
    expect(() => parseMetricLines("", "path")).toThrow(/at least one/);
    const json = { a: { b: [{ c: 7 }, { c: "8.5" }] }, s: "text" };
    expect(readPath(json, "a.b[0].c")).toBe(7);
    expect(readPath(json, "$.a.b[1].c")).toBe(8.5);
    expect(() => readPath(json, "a.b[2].c")).toThrow(/does not exist/);
    expect(() => readPath(json, "s")).toThrow(/not a number/);
    expect(() => readPath(json, "__proto__.x")).toThrow(/not allowed/);
    expect(() => readPath(json, "a.toString")).toThrow(/does not exist/);
  });
});

describe("cloud API", () => {
  it("lists the built-in provider plugins", async () => {
    const me = await open();
    const r = await me.get("/api/v1/cloud/providers").expect(200);
    expect(r.body.items.map((p: { id: string }) => p.id)).toEqual(["http-json", "manual", "cloudflare-workers", "neon", "vercel"]);
  });

  it("reads numbers from a JSON endpoint, hides the header secret and warns", async () => {
    const me = await open();
    used = 85;
    const created = await me.post("/api/v1/cloud/accounts", { provider: "http-json", name: "My service", credentials: { url: `${base}/usage`, headerName: "X-Api-Key", headerValue: "key-123", metrics: METRICS } }).expect(201);
    expect(JSON.stringify(created.body)).not.toContain("key-123");
    expect(created.body.credentials.headerValue).toEqual({ secret: true, set: true, value: null });
    expect(created.body.metrics.map((m: { key: string; value: number; percent: number | null }) => [m.key, m.value, m.percent])).toEqual([["bw", 85, 85], ["req", 1500, null]]);
    expect(seen.at(-1)!.auth).toBe("key-123");
    const inbox = (await me.get("/api/v1/notifications")).body.items;
    expect(inbox.map((i: { title: string }) => i.title)).toEqual(["My service: Bandwidth bei 80 %"]);
    expect(inbox[0].category).toBe("usage_warning");
    used = 99;
    const synced = await me.post(`/api/v1/cloud/accounts/${created.body.id}/sync`, {}).expect(201);
    expect(synced.body.metrics[0].value).toBe(99);
    const list = await me.get("/api/v1/cloud/accounts").expect(200);
    expect(JSON.stringify(list.body)).not.toContain("key-123");
    await me.patch(`/api/v1/cloud/accounts/${created.body.id}`, { limits: { req: 2000 }, name: "Renamed" }).expect(200);
    expect((await me.get("/api/v1/cloud/accounts")).body.items[0]).toMatchObject({ name: "Renamed", limits: { req: 2000 } });
    await me.del(`/api/v1/cloud/accounts/${created.body.id}`).expect(204);
    expect((await me.get("/api/v1/cloud/accounts")).body.items).toEqual([]);
  });

  it("explains what is wrong without echoing secrets", async () => {
    const me = await open();
    const body = (credentials: object) => ({ provider: "http-json", name: "x", credentials: { metrics: METRICS, ...credentials } });
    const detail = async (b: object) => (await me.post("/api/v1/cloud/accounts", b).expect(422)).body.detail as string;
    expect(await detail(body({ url: `${base}/usage`, headerName: "X-Api-Key", headerValue: "wrong-key" }))).toMatch(/refused access \(status 401\)/);
    expect(await detail(body({ url: `${base}/usage`, headerName: "Host", headerValue: "evil" }))).toMatch(/header name is not allowed/);
    expect(await detail(body({ url: `${base}/usage`, headerName: "X-Api-Key", headerValue: "a\r\nX-Evil: 1" }))).toMatch(/line breaks/);
    expect(await detail(body({ url: `${base}/redirect`, headerName: "X-Api-Key", headerValue: "key-123" }))).toMatch(/redirects/);
    expect(await detail(body({ url: `${base}/html`, headerName: "X-Api-Key", headerValue: "key-123" }))).toMatch(/not JSON/);
    expect(await detail(body({ url: `${base}/usage`, headerName: "X-Api-Key", headerValue: "key-123", metrics: "bw | B | GB | data.nope" }))).toMatch(/does not exist in the answer/);
    expect(await detail(body({ url: "not a url" }))).toMatch(/not a valid URL/);
    expect(await detail({ provider: "http-json", name: "x", credentials: { url: `${base}/usage` } })).toMatch(/Numbers to read is required/);
  });

  it("refuses local addresses unless the operator allows them", async () => {
    const me = await open({});
    const r = await me.post("/api/v1/cloud/accounts", { provider: "http-json", name: "x", credentials: { url: `${base}/usage`, metrics: METRICS } }).expect(422);
    expect(r.body.detail).toMatch(/private or local network|standard web ports/);
    expect(seen).toEqual([]);
    for (const url of ["http://169.254.169.254/latest/meta-data", "http://[::1]/x", "http://user:pw@example.org/x", "ftp://example.org/x"]) {
      expect((await me.post("/api/v1/cloud/accounts", { provider: "http-json", name: "x", credentials: { url, metrics: METRICS } }).expect(422)).body.detail).toMatch(/private or local|user name|only http/);
    }
  });

  it("an account whose credentials cannot be read any more stays visible and can be repaired or removed", async () => {
    const { app: a, db } = await readyApp("open", { config: { CRON_SECRET: "c".repeat(30) } });
    app = a;
    const me = agent(a);
    await me.register("cloud@example.org");
    const metrics = { metrics: "disk | Disk | GB | 40 | 50" };
    const { id } = (await me.post("/api/v1/cloud/accounts", { provider: "manual", name: "Hoster", credentials: metrics }).expect(201)).body;
    // What an import with another ENCRYPTION_KEY leaves behind; the last fetch is long ago.
    await db.kysely.updateTable("cloud_accounts").set({ credentials_ciphertext: Buffer.alloc(40).toString("base64") }).execute();
    await db.kysely.updateTable("cloud_snapshots").set({ attempted_at: "2026-01-01T00:00:00.000Z" }).execute();
    await me.get("/api/v1/dashboard").expect(200);
    expect((await me.get("/api/v1/cloud/accounts").expect(200)).body.items[0]).toMatchObject({ name: "Hoster", error: expect.stringMatching(/cannot be read/), metrics: [{ value: 40 }] });
    const cron = () => request(a.getHttpServer()).post("/api/v1/internal/usage/run").set("authorization", `Bearer ${"c".repeat(30)}`);
    expect((await cron()).body).toEqual({ checked: 1, synced: 0, failed: 1 });
    expect((await cron()).body).toEqual({ checked: 1, synced: 0, failed: 0 }); // not again every minute
    expect((await me.patch(`/api/v1/cloud/accounts/${id}`, { credentials: metrics }).expect(200)).body.error).toBeNull();
    await me.del(`/api/v1/cloud/accounts/${id}`).expect(204);
  });

  it("tracks numbers you enter yourself", async () => {
    const me = await open();
    const r = await me.post("/api/v1/cloud/accounts", { provider: "manual", name: "Hoster", credentials: { metrics: "disk | Disk | GB | 40 | 50" } }).expect(201);
    expect(r.body).toMatchObject({ approximate: true, metrics: [{ key: "disk", value: 40, percent: 80 }] });
    const p = await me.patch(`/api/v1/cloud/accounts/${r.body.id}`, { credentials: { metrics: "disk | Disk | GB | 49 | 50" } }).expect(200);
    expect(p.body.metrics[0].value).toBe(49);
    expect((await me.get("/api/v1/notifications")).body.items.map((i: { title: string }) => i.title).sort()).toEqual(["Hoster: Disk bei 80 %", "Hoster: Disk bei 95 %"].sort());
  });

  it("keeps accounts private and out of reach of skills-only tokens", async () => {
    const me = await open();
    const created = (await me.post("/api/v1/cloud/accounts", { provider: "manual", name: "Mine", credentials: { metrics: "a | A | | 1" } }).expect(201)).body;
    const { app: a2 } = { app: app! };
    const other = agent(a2);
    await other.register("other@example.org");
    expect((await other.get("/api/v1/cloud/accounts")).body.items).toEqual([]);
    await other.post(`/api/v1/cloud/accounts/${created.id}/sync`, {}).expect(404);
    await other.patch(`/api/v1/cloud/accounts/${created.id}`, { name: "x" }).expect(404);
    await other.del(`/api/v1/cloud/accounts/${created.id}`).expect(404);
    const skills = (await me.post("/api/v1/tokens", { name: "s", scope: "skills" })).body.token;
    const full = (await me.post("/api/v1/tokens", { name: "f", scope: "full" })).body.token;
    await request(a2.getHttpServer()).get("/api/v1/cloud/accounts").set("authorization", `Bearer ${skills}`).expect(403);
    await request(a2.getHttpServer()).get("/api/v1/cloud/accounts").set("authorization", `Bearer ${full}`).expect(200);
    await request(a2.getHttpServer()).get("/api/v1/cloud/accounts").expect(401);
  });

  it("lets a cron run the due syncs with the secret only", async () => {
    const me = await open();
    await me.post("/api/v1/cloud/accounts", { provider: "manual", name: "Mine", credentials: { metrics: "a | A | | 1" } }).expect(201);
    const http = request(app!.getHttpServer());
    await http.post("/api/v1/internal/usage/run").expect(401);
    await http.post("/api/v1/internal/usage/run").set("authorization", "Bearer wrong").expect(401);
    const ok = await http.get("/api/v1/internal/usage/run").set("authorization", `Bearer ${"c".repeat(30)}`).expect(200);
    expect(ok.body).toEqual({ checked: 1, synced: 0, failed: 0 }); // fetched a moment ago, not due
    await closeAndReopenWithoutSecret();
  });
});

async function closeAndReopenWithoutSecret() {
  await app?.close();
  const r = await readyApp("open");
  app = r.app;
  await request(app.getHttpServer()).post("/api/v1/internal/usage/run").set("authorization", "Bearer anything").expect(404);
}

describe("plugins", () => {
  it("loads providers from a file, and refuses mistakes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "qs-plugin-"));
    const file = join(dir, "plugin.mjs");
    writeFileSync(file, `export const usageProviders = [{ id: "demo", displayName: "Demo", fields: [], test: async () => ({ ok: true }), fetchUsage: async () => ({ approximate: false, metrics: [{ key: "x", label: "X", unit: "", value: 1 }] }) }];`);
    const loaded = await loadUsagePlugins([file]);
    expect(loaded.map((p) => p.id)).toEqual(["demo"]);
    const me = await (async () => {
      const r = await readyApp("open", { deps: { usageProviders: loaded } });
      app = r.app;
      const a = agent(r.app);
      await a.register("plug@example.org");
      return a;
    })();
    expect((await me.get("/api/v1/cloud/providers")).body.items.map((p: { id: string }) => p.id)).toEqual(["http-json", "manual", "cloudflare-workers", "neon", "vercel", "demo"]);
    const v = await me.post("/api/v1/cloud/accounts", { provider: "demo", name: "d", credentials: {} }).expect(201);
    expect(v.body.metrics[0].value).toBe(1);

    const bad = join(dir, "bad.mjs");
    writeFileSync(bad, "export default { nope: true };");
    await expect(loadUsagePlugins([bad])).rejects.toThrow(/does not export usage providers/);
    await expect(loadUsagePlugins([join(dir, "missing.mjs")])).rejects.toThrow(/could not load/);
    await expect(loadUsagePlugins(["../evil"])).rejects.toThrow(/neither a package name nor an absolute path/);
    await expect(loadUsagePlugins(["bad name"])).rejects.toThrow(/neither/);
    expect(await loadUsagePlugins([])).toEqual([]);
  });
});
