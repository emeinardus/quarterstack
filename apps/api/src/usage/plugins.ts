// SPDX-License-Identifier: AGPL-3.0-only
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { UsageProviderRegistry, type UsageProvider } from "@quarterstack/core";
import { httpJsonProvider, manualProvider } from "./providers";
import { cloudflareProvider, neonProvider, vercelProvider } from "./vendors";

const SPEC = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;

/** True if `p` looks like a usage provider. A plugin is trusted code the operator chose; this only catches mistakes. */
function isProvider(p: unknown): p is UsageProvider {
  const x = p as Partial<UsageProvider> | null;
  return !!x && typeof x.id === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(x.id) && typeof x.displayName === "string" && Array.isArray(x.fields) && typeof x.test === "function" && typeof x.fetchUsage === "function";
}

/**
 * Loads provider plugins named in QS_PLUGINS (npm package names or absolute file paths, comma separated).
 * A plugin module exports `usageProviders` (an array) or a default export (one provider or an array).
 * A plugin that cannot be loaded stops the start: a typo should not go unnoticed.
 */
export async function loadUsagePlugins(specs: string[], load: (s: string) => Promise<Record<string, unknown>> = (s) => import(s)): Promise<UsageProvider[]> {
  const out: UsageProvider[] = [];
  for (const spec of specs) {
    if (!SPEC.test(spec) && !isAbsolute(spec)) throw new Error(`QS_PLUGINS: "${spec.slice(0, 60)}" is neither a package name nor an absolute path`);
    let mod: Record<string, unknown>;
    try {
      mod = await load(isAbsolute(spec) ? pathToFileURL(spec).href : spec);
    } catch (e) {
      throw new Error(`QS_PLUGINS: could not load ${spec}: ${e instanceof Error ? e.message.split("\n")[0] : "error"}`);
    }
    const found = mod.usageProviders ?? mod.default;
    const list = Array.isArray(found) ? found : found ? [found] : [];
    if (list.length === 0 || !list.every(isProvider)) throw new Error(`QS_PLUGINS: ${spec} does not export usage providers (export usageProviders or a default export)`);
    out.push(...list);
  }
  return out;
}

export function buildUsageRegistry(options: { allowPrivateHosts: boolean; plugins?: UsageProvider[] }): UsageProviderRegistry {
  const registry = new UsageProviderRegistry().register(httpJsonProvider({ allowPrivateHosts: options.allowPrivateHosts })).register(manualProvider());
  for (const p of [cloudflareProvider(), neonProvider(), vercelProvider()]) registry.register(p);
  for (const p of options.plugins ?? []) registry.register(p);
  return registry;
}
