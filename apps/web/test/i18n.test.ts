// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { detectLang, t } from "../src/i18n";

describe("language", () => {
  it("prefers the stored choice over the browser", () => {
    expect(detectLang("de", "en-US")).toBe("de");
    expect(detectLang("en", "de-DE")).toBe("en");
  });
  it("is German for a German browser and English for everyone else", () => {
    expect(detectLang(null, "de-AT")).toBe("de");
    expect(detectLang(null, "fr-FR")).toBe("en");
    expect(detectLang("klingon", undefined)).toBe("en");
  });
  it("uses English as the main language", () => {
    expect(t("Save", "Speichern")).toBe("Save");
  });
});
