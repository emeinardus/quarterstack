// SPDX-License-Identifier: AGPL-3.0-only
import { api } from "./api";
import { lang, setLang, t, type Lang } from "./i18n";

/**
 * Switches the language. Shown on the sign-in page and in the setup wizard (this browser only), and under
 * "More" for signed-in people, where `apiUrl` saves the choice with the account too.
 */
export function LanguageSwitch({ apiUrl }: { apiUrl?: string }) {
  async function choose(next: Lang) {
    if (apiUrl) await api(apiUrl, "/v1/me", { method: "PATCH", json: { language: next } }).catch(() => undefined);
    setLang(next);
  }
  return (
    <div className="row" role="group" aria-label={t("Language", "Sprache")}>
      <span className="small muted">{t("Language", "Sprache")}</span>
      <button type="button" className={lang === "en" ? "btn pri" : "btn"} aria-pressed={lang === "en"} onClick={() => void choose("en")}>English</button>
      <button type="button" className={lang === "de" ? "btn pri" : "btn"} aria-pressed={lang === "de"} onClick={() => void choose("de")}>Deutsch</button>
    </div>
  );
}
