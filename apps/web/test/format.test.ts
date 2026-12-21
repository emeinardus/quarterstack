import { describe, expect, it } from "vitest";
import { formatTimestamp, safeHref } from "../src/api";

describe("formatTimestamp and safeHref", () => {
  it("formats in the given time zone", () => {
    expect(formatTimestamp("2026-12-21T09:30:00Z", "Europe/Berlin")).toBe("21 Dec 2026, 10:30");
    expect(formatTimestamp("nonsense")).toBe("nonsense");
  });
  it("only follows web addresses", () => {
    expect(safeHref("https://github.com/a/b/pull/1")).toBe("https://github.com/a/b/pull/1");
    expect(safeHref("javascript:alert(1)")).toBeUndefined();
    expect(safeHref("data:text/html,x")).toBeUndefined();
  });
});
