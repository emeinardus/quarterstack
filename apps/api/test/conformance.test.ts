import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { runConformance } from "../../cli/src/conformance/run";
import { violations } from "../../cli/src/conformance/validate";
// @ts-expect-error plain script without types
import { contractFiles } from "../../../scripts/openapi.mjs";
import { agent, readyApp } from "./helpers";

let app: INestApplication;
let url: string;

beforeAll(async () => {
  app = (await readyApp("open")).app;
  await app.listen(0, "127.0.0.1");
  url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api`;
  await agent(app).register("check@example.org");
});
afterAll(async () => {
  await app.close();
});

describe("API contract", () => {
  it("is up to date with the controllers (run `node scripts/openapi.mjs`)", () => {
    for (const [path, content] of Object.entries(contractFiles() as Record<string, string>)) expect(readFileSync(path, "utf8") === content, path).toBe(true);
  }, 60_000);

  it("is met by the reference backend", async () => {
    const checks = await runConformance({ url, email: "check@example.org", password: "correct horse battery" });
    expect(checks.filter((c) => c.problems.length)).toEqual([]);
    expect(checks.length).toBeGreaterThan(40);
  });

  it("notices a wrong answer", () => {
    const schema = { type: "object", properties: { n: { type: "number" }, s: { anyOf: [{ type: "null" }, { type: "string", enum: ["a"] }] } }, required: ["n"] };
    expect(violations(schema, { n: 1, s: null, more: true })).toEqual([]);
    expect(violations(schema, { s: "b" })).toEqual(["$.n: missing", '$.s: "b" is not one of a']);
  });
});
