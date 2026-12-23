// SPDX-License-Identifier: AGPL-3.0-only
import { isUnencryptedRemote } from "@quarterstack/db";
import { t } from "../i18n";
import type { DatabaseOption } from "../types";

/** Takes the address out of what people copy, for example `psql 'postgresql://...'`. */
export const connectionLink = (text: string) => /postgres(ql)?:\/\/[^\s'"]+/.exec(text)?.[0] ?? text;

/** Neon has a second server name for many short connections, which function platforms need. */
const pooled = (url: string) => url.replace(/@(ep-[a-z0-9-]+?)(-pooler)?(\.[^/]*neon\.tech)/, "@$1-pooler$3");

/** Any PostgreSQL: self-hosted, or a managed one whose link you already have. */
export const postgres: DatabaseOption = {
  id: "postgres",
  label: () => t("In a PostgreSQL database that exists already", "In einer PostgreSQL-Datenbank, die es schon gibt"),
  hint: () => t("You need its link. Fits Neon, Supabase, AWS, a server of your own and others.", "Du brauchst den Link dazu. Passt für Neon, Supabase, AWS, einen eigenen Server und andere."),
  needsDisk: false,
  async ask({ iv, serverless, tryDatabase }) {
    for (;;) {
      const typed = await iv.secret({
        id: "db.link",
        help: t(
          "The link looks like postgresql://user:password@host/database.\nYou find it with your provider under \"Connect\" or \"Connection string\".",
          "Der Link sieht so aus: postgresql://benutzer:passwort@server/datenbank\nDu findest ihn bei deinem Anbieter unter „Connect“ oder „Connection string“.",
        ),
        q: t("Link of the database", "Link der Datenbank"),
        clean: connectionLink,
        check: (v) => (/^postgres(ql)?:\/\/[^/]+@[^/]+\/./.test(v) && URL.canParse(v) ? null : t("That is no such link. It starts with postgresql:// and contains user, password, server and database.", "Das ist kein solcher Link. Er beginnt mit postgresql:// und enthält Benutzer, Passwort, Server und Datenbank.")),
      });
      const url = serverless ? pooled(typed) : typed;
      if (url !== typed) iv.info(t("Using the server name with connection pooling, which fits function platforms.", "Ich nehme den Servernamen mit Connection Pooling, der passt zu Function-Plattformen."));
      const problem = await iv.once("db.try", url, () => tryDatabase(url), (p) => !p);
      const host = new URL(url).hostname;
      const done = { summary: `PostgreSQL, ${host}`, url: async () => url };
      if (!problem) {
        iv.info(t(`✓ Connected to ${host}.`, `✓ Verbindung zu ${host} klappt.`));
        if (isUnencryptedRemote(url)) iv.info(t("Note: this connection is not encrypted. Add ?sslmode=require to the link unless both machines share a private network.", "Hinweis: Diese Verbindung ist unverschlüsselt. Hänge ?sslmode=require an den Link, außer beide Rechner sind im selben privaten Netz."));
        return { ...done, link: url };
      }
      iv.info(t(`✗ No connection from this computer: ${problem}`, `✗ Von diesem Rechner aus keine Verbindung: ${problem}`));
      const next = await iv.choose({
        id: "db.anyway",
        q: t("What now?", "Und jetzt?"),
        options: [
          { value: "again", label: t("Enter the link again", "Link noch einmal eingeben") },
          { value: "keep", label: t("Use it anyway", "Trotzdem verwenden"), hint: t("When only the server can reach the database, not this computer.", "Wenn nur der Server die Datenbank erreicht, dieser Rechner aber nicht.") },
        ],
      });
      if (next === "keep") return done;
      iv.forget("db.link", "db.anyway");
    }
  },
};
