import { describe, expect, it } from "vitest";
import { pendingChanges, type SettingItem } from "../src/Settings";

const item = (o: Partial<SettingItem> & { key: string }): SettingItem => ({
  group: "signin", secret: false, state: "editable", source: "file", value: null, isSet: false, example: null,
  description: { de: "", en: "" }, pendingRestart: false, ...o,
});

describe("pendingChanges", () => {
  const items = [
    item({ key: "A", value: "one", isSet: true }),
    item({ key: "B", value: null }),
    item({ key: "S", secret: true, isSet: true }),
    item({ key: "T", secret: true, isSet: false }),
    item({ key: "L", state: "locked", value: "x", isSet: true }),
    item({ key: "P", state: "platform", value: "y", isSet: true }),
  ];

  it("sends only what changed", () => {
    expect(pendingChanges(items, { A: "one", B: "" }, new Set())).toEqual({ set: {}, clear: [] });
    expect(pendingChanges(items, { A: " two ", B: "new" }, new Set())).toEqual({ set: { A: "two", B: "new" }, clear: [] });
  });

  it("clears a plain key when it is emptied, but not one that was never set", () => {
    expect(pendingChanges(items, { A: "  ", B: "" }, new Set())).toEqual({ set: {}, clear: ["A"] });
  });

  it("replaces or removes a secret, and ignores an empty field", () => {
    expect(pendingChanges(items, { S: "", T: "" }, new Set())).toEqual({ set: {}, clear: [] });
    expect(pendingChanges(items, { S: "fresh", T: "first" }, new Set())).toEqual({ set: { S: "fresh", T: "first" }, clear: [] });
    expect(pendingChanges(items, { S: "ignored" }, new Set(["S"]))).toEqual({ set: {}, clear: ["S"] });
    expect(pendingChanges(items, {}, new Set(["T"]))).toEqual({ set: {}, clear: [] });
  });

  it("never sends locked or platform-owned keys", () => {
    expect(pendingChanges(items, { L: "z", P: "z" }, new Set(["L", "P"]))).toEqual({ set: {}, clear: [] });
  });
});
