// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The web app speaks English (main language) and German. Every text carries both versions where it is
 * used: t("Save", "Speichern"). The language is the person's choice (More → Language), else German for
 * a German browser and English for everyone else. Changing it reloads the page, so texts can be
 * constants at module level.
 */
export type Lang = "en" | "de";

const KEY = "qd.lang";

export function detectLang(stored: string | null | undefined, browser: string | undefined): Lang {
  if (stored === "en" || stored === "de") return stored;
  return browser?.toLowerCase().startsWith("de") ? "de" : "en";
}

function readStored(): string | null {
  try {
    return globalThis.localStorage?.getItem(KEY) ?? null;
  } catch {
    return null; // storage blocked
  }
}

export const lang: Lang = detectLang(readStored(), typeof window === "undefined" ? undefined : window.navigator?.language);
export const locale = lang === "de" ? "de-DE" : "en-GB";

if (typeof document !== "undefined") document.documentElement.lang = lang;

export function t(en: string, de: string): string {
  return lang === "de" ? de : en;
}

export function setLang(next: Lang) {
  try {
    localStorage.setItem(KEY, next);
  } catch {
    return;
  }
  location.reload();
}
