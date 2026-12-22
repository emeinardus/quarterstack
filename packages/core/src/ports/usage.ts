// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Cloud usage is tracked through providers. Nothing in the core knows a specific vendor:
 * Vercel, Neon, Cloudflare, AWS, Azure or a self-written provider all implement this port
 * and register themselves in a UsageProviderRegistry.
 */
export interface UsageProvider {
  /** Stable id, e.g. "vercel" or "my-company-billing". */
  readonly id: string;
  readonly displayName: string;
  /** Credentials and settings the user enters when adding an account; secrets are stored encrypted. */
  readonly fields: UsageProviderField[];
  /** Checks the credentials and returns what was detected (account name, plan). */
  test(credentials: Record<string, string>): Promise<{ ok: true; accountLabel?: string; plan?: string } | { ok: false; error: string }>;
  /** Usage for the current billing period. Values only; limits come from the plan or the user. */
  fetchUsage(credentials: Record<string, string>, period: { from: Date; to: Date }): Promise<UsageReport>;
}

export interface UsageProviderField {
  key: string;
  label: string;
  secret: boolean;
  required: boolean;
  /** Show a multi-line text box (for lists). */
  multiline?: boolean;
  help?: string;
  /** Decides where the stored secrets are sent (a host name, say). Changing it asks for the secrets again; addresses (http…) always do. */
  destination?: boolean;
}

export interface UsageReport {
  plan?: string;
  /** True when the provider only offers estimates (e.g. free plans without a billing API). */
  approximate: boolean;
  metrics: UsageMetric[];
}

export interface UsageMetric {
  /** Provider-defined key, e.g. "data_transfer". */
  key: string;
  label: string;
  unit: string;
  value: number;
  /** Limit known from the plan; the user can override it per account. */
  limit?: number;
  /** Optional breakdown, e.g. per project or per service. */
  breakdown?: { name: string; value: number }[];
}

export class UsageProviderRegistry {
  private readonly providers = new Map<string, UsageProvider>();

  register(provider: UsageProvider): this {
    if (this.providers.has(provider.id)) throw new Error(`usage provider "${provider.id}" is already registered`);
    this.providers.set(provider.id, provider);
    return this;
  }

  get(id: string): UsageProvider {
    const p = this.providers.get(id);
    if (!p) throw new Error(`unknown usage provider "${id}"`);
    return p;
  }

  list(): UsageProvider[] {
    return [...this.providers.values()];
  }
}

/** Share of a limit in percent, or null when no limit is known. */
export function usagePercent(m: Pick<UsageMetric, "value" | "limit">): number | null {
  return m.limit && m.limit > 0 ? Math.round((m.value / m.limit) * 1000) / 10 : null;
}

/** Thresholds crossed by a metric, highest first, for warnings at e.g. 80 and 95 percent. */
export function crossedThresholds(m: Pick<UsageMetric, "value" | "limit">, thresholds = [95, 80]): number[] {
  const p = usagePercent(m);
  return p === null ? [] : thresholds.filter((t) => p >= t).sort((a, b) => b - a);
}
