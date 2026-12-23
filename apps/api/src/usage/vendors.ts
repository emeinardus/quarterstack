// SPDX-License-Identifier: AGPL-3.0-only
// Ready-made providers for some services. They are optional: nothing is set up until a person adds an account,
// and the core knows none of them. Each calls only the one fixed address of its service and follows no redirects.
import type { UsageMetric, UsageProvider, UsageReport } from "@quarterstack/core";

type Fetch = typeof fetch;
type Period = { from: Date; to: Date };
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_PROJECTS = 20;

async function call(http: Fetch, url: string, token: string, init: { method?: string; body?: string } = {}): Promise<string> {
  let res: Response;
  try {
    res = await http(url, { ...init, redirect: "error", signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${token}`, accept: "application/json", "content-type": "application/json", "user-agent": "Quarterstack-usage/1" } });
  } catch {
    throw new Error("the service could not be reached");
  }
  if (res.status === 401 || res.status === 403) throw new Error(`the service refused access (status ${res.status}); check the token, its permissions and your plan`);
  if (res.status === 404) throw new Error("not found (status 404); check the ids");
  if (!res.ok) throw new Error(`the service answered with status ${res.status}`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) throw new Error("the answer is too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("the answer is not JSON");
  }
}

const number = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round = (v: number) => Math.round(v * 100) / 100;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "other";

const provider = (p: Omit<UsageProvider, "test">, label: (c: Record<string, string>) => string): UsageProvider => ({
  ...p,
  async test(c) {
    try {
      const to = new Date();
      await p.fetchUsage(c, { from: new Date(to.getTime() - 86_400_000), to });
      return { ok: true, accountLabel: label(c) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "the check failed" };
    }
  },
});

/** Vercel's billing charges (FOCUS format, one JSON object per line). */
export function vercelProvider(http: Fetch = fetch): UsageProvider {
  return provider(
    {
      id: "vercel",
      displayName: "Vercel",
      fields: [
        { key: "token", label: "Access token", secret: true, required: true, help: "vercel.com → Account Settings → Tokens" },
        { key: "teamId", label: "Team ID or slug", secret: false, required: true, help: "Team settings → General. Billing data needs a plan that offers it." },
      ],
      async fetchUsage(c, period: Period): Promise<UsageReport> {
        const team = (c.teamId ?? "").trim();
        const q = new URLSearchParams({ from: period.from.toISOString(), to: new Date(Math.min(period.to.getTime(), Date.now())).toISOString() });
        q.set(team.startsWith("team_") ? "teamId" : "slug", team);
        const text = await call(http, `https://api.vercel.com/v1/billing/charges?${q}`, c.token ?? "");
        const services = new Map<string, { value: number; unit: string }>();
        const projects = new Map<string, number>();
        let cost = 0;
        for (const line of text.split("\n")) {
          if (!line.trim()) continue;
          const row = parse(line) as { ServiceName?: string; ConsumedQuantity?: unknown; ConsumedUnit?: string | null; EffectiveCost?: unknown; Tags?: { ProjectName?: string } };
          cost += number(row.EffectiveCost);
          const project = row.Tags?.ProjectName;
          if (project) projects.set(project, (projects.get(project) ?? 0) + number(row.EffectiveCost));
          if (row.ServiceName && row.ConsumedUnit) {
            const s = services.get(row.ServiceName) ?? { value: 0, unit: row.ConsumedUnit };
            s.value += number(row.ConsumedQuantity);
            services.set(row.ServiceName, s);
          }
        }
        const metrics: UsageMetric[] = [{ key: "cost", label: "Cost", unit: "USD", value: round(cost), breakdown: [...projects].map(([name, value]) => ({ name, value: round(value) })) }];
        for (const [name, s] of [...services].sort(([a], [b]) => a.localeCompare(b)).slice(0, 30)) metrics.push({ key: slug(name), label: name, unit: s.unit, value: round(s.value) });
        return { approximate: false, metrics };
      },
    },
    (c) => c.teamId ?? "Vercel",
  );
}

/** Neon's project figures for its current billing period (also on the free plan, where they are estimates). */
export function neonProvider(http: Fetch = fetch): UsageProvider {
  return provider(
    {
      id: "neon",
      displayName: "Neon",
      fields: [
        { key: "token", label: "API key", secret: true, required: true, help: "console.neon.tech → Account settings → API keys" },
        { key: "projects", label: "Project IDs", secret: false, required: true, help: "One or more, separated by commas (Project settings → General)" },
      ],
      async fetchUsage(c): Promise<UsageReport> {
        const ids = (c.projects ?? "").split(/[,\s]+/).filter(Boolean);
        if (ids.length === 0 || ids.length > MAX_PROJECTS) throw new Error(`enter 1 to ${MAX_PROJECTS} project ids`);
        const rows: { name: string; compute: number; storage: number; transfer: number }[] = [];
        for (const id of ids) {
          const body = parse(await call(http, `https://console.neon.tech/api/v2/projects/${encodeURIComponent(id)}`, c.token ?? "")) as { project?: Record<string, unknown> };
          const p = body.project;
          if (!p) throw new Error("the answer has no project");
          rows.push({ name: String(p.name ?? id), compute: number(p.compute_time_seconds) / 3600, storage: number(p.data_storage_bytes_hour) / (744 * 1e9), transfer: number(p.data_transfer_bytes) / 1e9 });
        }
        const metric = (key: "compute" | "storage" | "transfer", label: string, unit: string): UsageMetric => ({ key, label, unit, value: round(rows.reduce((a, r) => a + r[key], 0)), breakdown: rows.map((r) => ({ name: r.name, value: round(r[key]) })) });
        return { approximate: true, metrics: [metric("compute", "Compute", "CU-hours"), metric("storage", "Storage", "GB-month"), metric("transfer", "Data transfer", "GB")] };
      },
    },
    (c) => `Neon (${(c.projects ?? "").split(/[,\s]+/).filter(Boolean).length})`,
  );
}

const WORKERS_QUERY = `query ($account: String!, $from: Time!, $to: Time!) {
  viewer { accounts(filter: { accountTag: $account }) {
    workersInvocationsAdaptive(limit: 10000, filter: { datetime_geq: $from, datetime_leq: $to }) { sum { requests errors subrequests } }
  } }
}`;

/** Cloudflare Workers figures from the GraphQL Analytics API. */
export function cloudflareProvider(http: Fetch = fetch): UsageProvider {
  return provider(
    {
      id: "cloudflare-workers",
      displayName: "Cloudflare Workers",
      fields: [
        { key: "token", label: "API token", secret: true, required: true, help: "Permission: Account Analytics, read" },
        { key: "accountId", label: "Account ID", secret: false, required: true },
      ],
      async fetchUsage(c, period: Period): Promise<UsageReport> {
        const variables = { account: (c.accountId ?? "").trim(), from: period.from.toISOString(), to: new Date(Math.min(period.to.getTime(), Date.now())).toISOString() };
        const body = parse(await call(http, "https://api.cloudflare.com/client/v4/graphql", c.token ?? "", { method: "POST", body: JSON.stringify({ query: WORKERS_QUERY, variables }) })) as {
          data?: { viewer?: { accounts?: { workersInvocationsAdaptive?: { sum: Record<string, unknown> }[] }[] } };
          errors?: { message?: string }[] | null;
        };
        if (body.errors?.length) throw new Error(`Cloudflare: ${String(body.errors[0]?.message ?? "error").slice(0, 200)}`);
        const account = body.data?.viewer?.accounts?.[0];
        if (!account) throw new Error("no such account for this token");
        const sum = (k: string) => (account.workersInvocationsAdaptive ?? []).reduce((a, r) => a + number(r.sum[k]), 0);
        const metric = (key: string, label: string): UsageMetric => ({ key, label, unit: "", value: sum(key) });
        return { approximate: true, metrics: [metric("requests", "Requests"), metric("errors", "Errors"), metric("subrequests", "Subrequests")] };
      },
    },
    (c) => c.accountId ?? "Cloudflare",
  );
}
