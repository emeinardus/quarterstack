import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { newKey } from "../src/browser";

describe("plain http", () => {
  it("makes random keys the server accepts", () => {
    expect(newKey()).toMatch(/^[0-9a-f]{32}$/);
    expect(newKey(32)).toHaveLength(64);
    expect(newKey()).not.toBe(newKey());
  });

  it("nothing uses what exists on https only", () => {
    const dir = join(__dirname, "../src");
    for (const f of readdirSync(dir)) if (f !== "browser.ts") expect(readFileSync(join(dir, f), "utf8"), f).not.toMatch(/randomUUID|navigator\.clipboard/);
  });
});
