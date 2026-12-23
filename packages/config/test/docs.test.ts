import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONFIG_DOCS, configSchema, renderConfigDocs } from "../src";

const keys = Object.keys(configSchema._def.schema.shape);

describe("configuration documentation", () => {
  it("documents every key in German and English", () => {
    const missing = keys.filter((k) => !CONFIG_DOCS[k]?.de || !CONFIG_DOCS[k]?.en);
    expect(missing).toEqual([]);
    const stale = Object.keys(CONFIG_DOCS).filter((k) => !keys.includes(k));
    expect(stale).toEqual([]);
  });

  it.each(["de", "en"] as const)("the generated configuration page (%s) is up to date (run pnpm docs:generate)", (lang) => {
    const file = readFileSync(new URL(`../../../contract/configuration.${lang}.md`, import.meta.url), "utf8");
    expect(file).toBe(renderConfigDocs(lang, keys) + "\n");
  });
});
