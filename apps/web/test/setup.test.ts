import { describe, expect, it } from "vitest";
import { isAddress, isLocal } from "../src/Setup";
import { SIDEBAR } from "../src/Shell";

describe("setup wizard", () => {
  it("takes only addresses the server will accept", () => {
    for (const ok of ["https://qs.example.org", "http://192.168.1.5:8080/", " https://qs.example.org "]) expect(isAddress(ok), ok).toBe(true);
    for (const bad of ["", "qs.example.org", "localhost:8080", "ftp://x.org", "https://", "https:// x"]) expect(isAddress(bad), bad).toBe(false);
  });
  it("notices an address other devices cannot open", () => {
    for (const local of ["http://localhost:8080", "http://127.0.0.1:8080", "http://[::1]:8080"]) expect(isLocal(local), local).toBe(true);
    for (const other of ["http://192.168.1.5:8080", "https://qs.example.org", "localhost"]) expect(isLocal(other), other).toBe(false);
  });
});

describe("sidebar", () => {
  it("has an icon of its own for every entry, because folded it shows nothing else", () => {
    expect(new Set(SIDEBAR.map((n) => n.icon)).size).toBe(SIDEBAR.length);
  });
});
