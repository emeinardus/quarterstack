// SPDX-License-Identifier: AGPL-3.0-only
import type { UserId } from "../domain/ids";
import type { Language } from "./mail-templates";

/** Where messages take their language from: the account's choice, otherwise the instance's default. */
export interface LanguageSettings {
  language: Language;
  languageFor?: (user: UserId) => Promise<Language | null | undefined>;
}

export async function languageOf(settings: LanguageSettings, user: UserId): Promise<Language> {
  return (await settings.languageFor?.(user)) ?? settings.language;
}
