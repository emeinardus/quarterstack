import { describe, expect, it } from "vitest";
import { sharedText } from "../src/Capture";

describe("share target text", () => {
  it("joins title, text and address", () => {
    expect(sharedText("?title=Ein%20Artikel&text=Lesenswert&url=https%3A%2F%2Fexample.org%2Fa")).toBe("Ein Artikel\nLesenswert\nhttps://example.org/a");
  });
  it("says a repeated address only once", () => {
    expect(sharedText("?text=https%3A%2F%2Fexample.org&url=https%3A%2F%2Fexample.org")).toBe("https://example.org");
  });
  it("is empty without parameters", () => {
    expect(sharedText("")).toBe("");
    expect(sharedText("?foo=bar")).toBe("");
  });
});
