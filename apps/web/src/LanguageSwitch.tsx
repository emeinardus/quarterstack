// SPDX-License-Identifier: AGPL-3.0-only
import { lang, setLang, t } from "./i18n";

/** Switches the language of this browser. Shown on the sign-in page, in the setup wizard and under "More". */
export function LanguageSwitch() {
  return (
    <div className="row" role="group" aria-label={t("Language", "Sprache")}>
      <span className="small muted">{t("Language", "Sprache")}</span>
      <button type="button" className={lang === "en" ? "btn pri" : "btn"} aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
      <button type="button" className={lang === "de" ? "btn pri" : "btn"} aria-pressed={lang === "de"} onClick={() => setLang("de")}>Deutsch</button>
    </div>
  );
}
