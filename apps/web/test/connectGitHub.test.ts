import { describe, expect, it } from "vitest";
import { connectValues } from "../src/ConnectGitHub";

describe("connecting GitHub from its page", () => {
  const base = { GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret" };
  it("also switches on signing in with GitHub and keeps the other methods", () => {
    expect(connectValues([{ key: "AUTH_METHODS", state: "editable", value: null }], " id ", "secret ")).toEqual({ ...base, AUTH_METHODS: "local,github" });
    expect(connectValues([{ key: "AUTH_METHODS", state: "editable", value: "oidc" }], "id", "secret")).toEqual({ ...base, AUTH_METHODS: "oidc,github" });
  });
  it("leaves the methods alone when GitHub is one already or the platform decides", () => {
    expect(connectValues([{ key: "AUTH_METHODS", state: "editable", value: "local,github" }], "id", "secret")).toEqual(base);
    expect(connectValues([{ key: "AUTH_METHODS", state: "platform", value: "local" }], "id", "secret")).toEqual(base);
  });
});
