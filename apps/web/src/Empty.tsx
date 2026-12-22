// SPDX-License-Identifier: AGPL-3.0-only
import { t } from "./i18n";

/** What a widget or page shows while there is nothing behind it yet: one sentence and the way to change that. */
export function Empty({ text, href, label }: { text: string; href?: string; label?: string }) {
  return (
    <div className="stack" style={{ padding: 16, gap: 12 }}>
      <p className="muted" style={{ margin: 0 }}>{text}</p>
      {href && <div><a className="btn" href={href}>{label ?? t("Set up", "Einrichten")}</a></div>}
    </div>
  );
}
