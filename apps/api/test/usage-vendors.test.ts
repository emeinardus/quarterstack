import { describe, expect, it } from "vitest";
import { cloudflareProvider, neonProvider, vercelProvider } from "../src/usage/vendors";

const period = { from: new Date("2026-05-01T00:00:00Z"), to: new Date("2026-06-01T00:00:00Z") };

function http(answer: (url: URL, body: string) => { status?: number; body: string }) {
  const seen: { url: URL; auth: string; redirect?: string }[] = [];
  const f = (async (input: string, init: RequestInit) => {
    const url = new URL(input);
    seen.push({ url, auth: (init.headers as Record<string, string>).authorization!, redirect: init.redirect });
    const a = answer(url, String(init.body ?? ""));
    return new Response(a.body, { status: a.status ?? 200 });
  }) as unknown as typeof fetch;
  return { f, seen };
}

describe("vendor usage providers", () => {
  it("adds up Vercel's billing lines", async () => {
    const row = (ServiceName: string, q: string, cost: string, project: string) => JSON.stringify({ ServiceName, ConsumedQuantity: q, ConsumedUnit: "Requests", EffectiveCost: cost, Tags: { ProjectName: project } });
    const { f, seen } = http(() => ({ body: [row("Edge Requests", "100", "1.25", "site"), row("Edge Requests", "50", "0.5", "api"), JSON.stringify({ ServiceName: "Pro seat", ConsumedQuantity: null, ConsumedUnit: null, EffectiveCost: "20" })].join("\n") + "\n" }));
    const r = await vercelProvider(f).fetchUsage({ token: "t0k", teamId: "team_abc" }, period);
    expect(r.metrics).toEqual([
      { key: "cost", label: "Cost", unit: "USD", value: 21.75, breakdown: [{ name: "site", value: 1.25 }, { name: "api", value: 0.5 }] },
      { key: "edge_requests", label: "Edge Requests", unit: "Requests", value: 150 },
    ]);
    expect(seen[0]!.url.origin + seen[0]!.url.pathname).toBe("https://api.vercel.com/v1/billing/charges");
    expect(seen[0]!.url.searchParams.get("teamId")).toBe("team_abc");
    expect(seen[0]).toMatchObject({ auth: "Bearer t0k", redirect: "error" });
  });

  it("reads Neon projects and sums them", async () => {
    const { f, seen } = http((url) => ({ body: JSON.stringify({ project: { name: url.pathname.split("/").pop(), compute_time_seconds: 7200, data_storage_bytes_hour: 744e9, data_transfer_bytes: 5e8 } }) }));
    const r = await neonProvider(f).fetchUsage({ token: "k", projects: "one, two" }, period);
    expect(r.metrics.map((m) => [m.key, m.value])).toEqual([["compute", 4], ["storage", 2], ["transfer", 1]]);
    expect(seen.map((s) => s.url.pathname)).toEqual(["/api/v2/projects/one", "/api/v2/projects/two"]);
  });

  it("reads Cloudflare Workers figures and reports errors of the query", async () => {
    const ok = http(() => ({ body: JSON.stringify({ data: { viewer: { accounts: [{ workersInvocationsAdaptive: [{ sum: { requests: 3, errors: 1, subrequests: 2 } }] }] } } }) }));
    expect((await cloudflareProvider(ok.f).fetchUsage({ token: "k", accountId: "a" }, period)).metrics.map((m) => m.value)).toEqual([3, 1, 2]);
    const bad = http(() => ({ body: JSON.stringify({ data: null, errors: [{ message: "not authorized" }] }) }));
    await expect(cloudflareProvider(bad.f).fetchUsage({ token: "k", accountId: "a" }, period)).rejects.toThrow("not authorized");
  });

  it("says why a check failed, without the token", async () => {
    const { f } = http(() => ({ status: 403, body: "no, t0k" }));
    const r = await vercelProvider(f).test({ token: "t0k", teamId: "x" });
    expect(r).toEqual({ ok: false, error: expect.stringContaining("403") });
    expect(JSON.stringify(r)).not.toContain("t0k");
  });
});
