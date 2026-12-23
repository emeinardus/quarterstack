// SPDX-License-Identifier: AGPL-3.0-only

export type Lang = "en" | "de";

let current: Lang = "en";
export const setLang = (lang: Lang) => void (current = lang);
export const t = (en: string, de: string) => (current === "de" ? de : en);
