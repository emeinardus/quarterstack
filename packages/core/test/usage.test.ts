import { describe, expect, it } from "vitest";
import { UsageProviderRegistry, crossedThresholds, usagePercent, type UsageProvider } from "../src";

const fake = (id: string): UsageProvider => ({
  id,
  displayName: id,
  fields: [{ key: "token", label: "API token", secret: true, required: true }],
  test: async (c) => (c.token ? { ok: true, plan: "free" } : { ok: false, error: "missing token" }),
  fetchUsage: async () => ({ approximate: false, metrics: [{ key: "requests", label: "Requests", unit: "count", value: 85, limit: 100 }] }),
});

describe("usage providers", () => {
  it("registers any provider by id and rejects duplicates", async () => {
    const r = new UsageProviderRegistry().register(fake("cloud-a")).register(fake("cloud-b"));
    expect(r.list().map((p) => p.id)).toEqual(["cloud-a", "cloud-b"]);
    expect(() => r.register(fake("cloud-a"))).toThrow("already registered");
    expect(() => r.get("nope")).toThrow("unknown usage provider");
    expect(await r.get("cloud-b").test({ token: "x" })).toEqual({ ok: true, plan: "free" });
  });

  it("computes percentages and crossed thresholds", () => {
    expect(usagePercent({ value: 86, limit: 100 })).toBe(86);
    expect(usagePercent({ value: 5 })).toBeNull();
    expect(crossedThresholds({ value: 96, limit: 100 })).toEqual([95, 80]);
    expect(crossedThresholds({ value: 50, limit: 100 })).toEqual([]);
  });
});
