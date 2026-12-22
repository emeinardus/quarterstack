// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import { copyText } from "./browser";
import { t } from "./i18n";

/** Step one of connecting GitHub: where to register the app, and the values to enter there. */
export function RegisterApp({ mode, registerUrl, homepageUrl, callbackUrl }: { mode: "app" | "oauth"; registerUrl: string; homepageUrl: string; callbackUrl: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const values = [
    { label: mode === "app" ? "GitHub App name" : "Application name", value: "Quarterdeck" },
    { label: "Homepage URL", value: homepageUrl },
    { label: mode === "app" ? "Callback URL" : "Authorization callback URL", value: callbackUrl },
  ];
  return (
    <>
      <p className="muted" style={{ margin: 0 }}>
        {t("1. Register an app on GitHub with these values.", "1. Registriere bei GitHub eine App mit diesen Werten.")}{" "}
        {mode === "app" && t("The permissions it needs are listed in the docs, page “GitHub”.", "Die nötigen Rechte stehen in der Doku, Seite „GitHub“.")}
      </p>
      <div><a className="btn" href={registerUrl} target="_blank" rel="noreferrer">{t("Open GitHub", "GitHub öffnen")}</a></div>
      <dl className="stack small" style={{ margin: 0 }}>
        {values.map((v) => (
          <div key={v.label} className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
            <div style={{ minWidth: 0 }}><dt className="muted">{v.label}</dt><dd style={{ margin: 0, overflowWrap: "anywhere" }}><code>{v.value}</code></dd></div>
            <button type="button" className="btn" style={{ flexShrink: 0 }} aria-label={t(`Copy ${v.label}`, `${v.label} kopieren`)} onClick={() => void copyText(v.value).then(() => setCopied(v.label), () => setFailed(true))}>{copied === v.label ? t("Copied", "Kopiert") : t("Copy", "Kopieren")}</button>
          </div>
        ))}
      </dl>
      {failed && <div className="error" role="alert">{t("The browser refused to copy.", "Kopieren wurde vom Browser verweigert.")}</div>}
    </>
  );
}
