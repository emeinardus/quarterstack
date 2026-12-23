import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { configSchema, generateInstanceSecrets } from "@quarterstack/config";
import { mountFrontend } from "../src/http/frontend";
import type { Runtime } from "../src/runtime";

const configJson = async (extra: Record<string, string>) => {
  const config = configSchema.parse({ QS_PUBLIC_URL: "http://localhost:8080", DATABASE_URL: "sqlite::memory:", ...generateInstanceSecrets(), ...extra });
  const app = express();
  mountFrontend(app, { mode: "ready", config, db: {}, envFile: "", webDir: null } as unknown as Runtime);
  return (await request(app).get("/config.json").set("host", "192.168.1.5:8080").expect(200)).body;
};

describe("config.json for the web app", () => {
  it("keeps the API on the address the page was opened with, so localhost and the network address both work", async () => {
    expect((await configJson({})).apiUrl).toBe("/api");
  });
  it("names an API that lives elsewhere", async () => {
    expect((await configJson({ QS_API_URL: "https://api.example.org/api" })).apiUrl).toBe("https://api.example.org/api");
  });
});
