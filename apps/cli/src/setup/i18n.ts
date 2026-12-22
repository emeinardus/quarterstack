// SPDX-License-Identifier: AGPL-3.0-only

export type Lang = "en" | "de";

/** The language of the machine; anything but German is answered in English. */
export function systemLang(env: NodeJS.ProcessEnv = process.env): Lang {
  const locale = env.LC_ALL || env.LC_MESSAGES || env.LANG || Intl.DateTimeFormat().resolvedOptions().locale;
  return /^de\b|^de[_-]/i.test(locale) ? "de" : "en";
}

let current: Lang = "en";
export const setLang = (lang: Lang) => void (current = lang);
export const t = (en: string, de: string) => (current === "de" ? de : en);
