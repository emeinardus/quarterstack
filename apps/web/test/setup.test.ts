import { describe, expect, it } from "vitest";
import { isAddress } from "../src/Setup";
import { SIDEBAR } from "../src/Shell";

describe("setup wizard", () => {
  it("takes only addresses the server will accept", () => {
    for (const ok of ["https://qd.example.org", "http://192.168.1.5:8080/", " https://qd.example.org "]) expect(isAddress(ok), ok).toBe(true);
    for (const bad of ["", "qd.example.org", "localhost:8080", "ftp://x.org", "https://", "https:// x"]) expect(isAddress(bad), bad).toBe(false);
  });
});

describe("sidebar", () => {
  it("has an icon of its own for every entry, because folded it shows nothing else", () => {
    expect(new Set(SIDEBAR.map((n) => n.icon)).size).toBe(SIDEBAR.length);
  });
});
