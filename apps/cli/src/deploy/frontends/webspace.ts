// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { t } from "../../setup/i18n";
import { frontend, need, type Answers, type AskContext, type SshLogin } from "../adapter";
import { askHost, hostKeyField } from "../ask";
import { openFtps } from "../ftps";
import { DeployError } from "../release";
import { openSftp } from "../sftp";
import { uploadSite, type Webspace } from "../upload";

const common = {
  host: z.string().min(1),
  user: z.string().min(1),
  /** The folder the address points to (document root). */
  path: z.string().min(1).default("."),
  /** Allows the first upload into a folder that already has a website. */
  replace: z.boolean().default(false),
};
const sftpFields = { ...common, port: z.number().int().default(22), hostKey: hostKeyField };
const ftpsFields = { ...common, port: z.number().int().default(21) };

type Login = { type: string; host: string; port: number; user: string; path: string; hostKey?: string };

export async function openWebspace(spec: Login, secrets: Record<string, string>): Promise<Webspace> {
  if (spec.type === "ftps") return openFtps({ ...spec, password: need(secrets, "FRONTEND_PASSWORD", "password of the FTP user") });
  const privateKey = secrets.FRONTEND_SSH_KEY;
  return openSftp({ ...spec, privateKey, password: privateKey ? undefined : need(secrets, "FRONTEND_PASSWORD", "password of the SFTP user; or FRONTEND_SSH_KEY") });
}

const webspace = <S extends typeof sftpFields | typeof ftpsFields>(type: "sftp" | "ftps", fields: S, ask?: (ctx: AskContext) => Promise<Answers>) =>
  frontend({
    type,
    label: () => t("On web space", "Auf Webspace"),
    hint: () => t("Ordinary web hosting, for example at netcup, Strato, IONOS or Hetzner. You need its FTP or SFTP login.", "Normales Webhosting, zum Beispiel bei netcup, Strato, IONOS oder Hetzner. Du brauchst die FTP- oder SFTP-Zugangsdaten."),
    fields,
    kind: "webspace",
    live: true,
    async deploy(site, { spec, secrets, release, out, wait }) {
      const s = spec as unknown as Login & { replace: boolean };
      const open = async (more: number): Promise<Webspace> => {
        try {
          return await openWebspace({ ...s, type }, secrets);
        } catch (err) {
          // Web hosting turns away some connections from data centres for a while; the next one often gets through.
          if (!more || !(err instanceof DeployError) || !/timed out|ECONN|ETIMEDOUT|EHOSTUNREACH/i.test(err.message)) throw err;
          out(`${err.message} Trying again in 20 seconds ...`);
          await wait(20_000);
          return open(more - 1);
        }
      };
      const space = await open(3);
      try {
        const r = await uploadSite(space, site, release.version, s.replace);
        out(`Web app: ${r.uploaded} files uploaded, ${r.unchanged} unchanged, ${r.removed} old ones deleted.`);
      } finally {
        await space.close();
      }
    },
    ask,
  });

/** One entry in the wizard for both: which of the two a web space speaks is found out by trying. */
export const sftp = webspace("sftp", sftpFields, askWebspace);
export const ftps = webspace("ftps", ftpsFields);

const PUBLIC_FOLDERS = ["httpdocs", "public_html", "htdocs", "html", "www", "public"];
const SYSTEM = /^(\..*|bin|boot|conf|conf-options|dev|error_docs|etc|git|home|lib\d*|logs?|mail|node_modules|opt|private|proc|root|run|sbin|sessions?|srv|ssl|statistics|sys|tmp|usr|var|vhosts)$/i;
const OTHER = "\0other";
const AGAIN = "\0again";

interface Folder {
  path: string;
  content: string[];
}

/** Folders a website can be in, the one named like the address first. */
async function findFolders(space: Pick<Webspace, "list">, host: string): Promise<Folder[]> {
  const names = (await space.list()).filter((n) => !SYSTEM.test(n));
  const found: Folder[] = [];
  for (const name of names.slice(0, 40)) {
    const content = await space.list(name);
    if (!content.length && /\.[a-z0-9]{2,5}$/i.test(name) && !host.endsWith(name)) continue; // a file, or nothing to see
    const inner = PUBLIC_FOLDERS.find((p) => content.includes(p));
    if (inner && !PUBLIC_FOLDERS.includes(name)) found.push({ path: `${name}/${inner}`, content: await space.list(`${name}/${inner}`) });
    else found.push({ path: name, content });
  }
  const own = (f: Folder) => (f.path.split("/")[0] === host ? 0 : 1);
  return found.sort((a, b) => own(a) - own(b) || a.path.localeCompare(b.path));
}

const isEmpty = (f: Folder) => f.content.every((n) => /^(\.|cgi-bin$|favicon\.ico$|robots\.txt$)/.test(n)) && !f.content.includes(".htaccess");
const isOurs = (f: Folder) => f.content.includes(".quarterstack.json");

async function askWebspace({ iv, ssh, url }: AskContext): Promise<Answers> {
  const web = new URL(url).hostname;
  for (;;) {
    const { host, port, given } = await askHost(iv, "web.host", t("Server of the web space", "Server des Webspace"), t("Your hosting company names it with the FTP or SFTP login: a name or an IP address.", "Dein Anbieter nennt ihn bei den FTP- oder SFTP-Zugangsdaten: ein Name oder eine IP-Adresse."), 22);
    const user = await iv.ask({ id: "web.user", q: t("User name", "Benutzername") });
    const password = await iv.secret({ id: "web.password", q: t("Password", "Passwort") });
    const secrets = { FRONTEND_PASSWORD: password };
    try {
      const login = await iv.once("web.try", [host, port, user, password], () => connectSomehow(ssh, { host, port, user }, given, secrets));
      iv.info(t(`✓ Signed in (${login.type === "sftp" ? "SFTP" : "FTP over TLS"}).`, `✓ Anmeldung klappt (${login.type === "sftp" ? "SFTP" : "FTP mit Verschlüsselung"}).`));
      let look = 0;
      for (;;) {
        const folders = await iv.once(`web.folders`, [login, look], async () => {
          const space = await ssh.openWebspace({ ...login, path: "." }, secrets);
          return findFolders(space, web).finally(() => space.close());
        });
        const match = folders.find((f) => f.path.split("/")[0] === web);
        const state = (f: Folder) => (isOurs(f) ? t("Quarterstack is in it", "Quarterstack liegt darin") : isEmpty(f) ? t("empty", "leer") : t("has files in it", "enthält schon Dateien"));
        const chosen = await iv.choose({
          id: "web.folder",
          help: match
            ? t("The files go into the folder your address points to.", "Die Dateien kommen in den Ordner, auf den deine Adresse zeigt.")
            : t(`There is no folder named ${web} here. If you have not created this address with your hosting company yet, do that first, then look again.\nIf it exists, choose the folder it points to; your hosting company shows it with the domain ("document root").`, `Hier gibt es keinen Ordner namens ${web}. Falls du die Adresse bei deinem Anbieter noch nicht angelegt hast, mach das zuerst und sieh dann neu nach.\nGibt es sie schon, wähle den Ordner, auf den sie zeigt; dein Anbieter zeigt ihn bei der Domain an („Dokumentenstamm“, „Document Root“).`),
          q: t(`Which folder belongs to ${web}?`, `Welcher Ordner gehört zu ${web}?`),
          options: [
            ...(match ? [] : [{ value: AGAIN, label: t("I have created the address now, look again", "Ich habe die Adresse jetzt angelegt, neu nachsehen") }]),
            ...folders.map((f) => ({ value: f.path, label: `${f.path}  (${state(f)})` })),
            { value: OTHER, label: t("Another folder", "Ein anderer Ordner") },
          ],
          ...(match && { def: match.path }),
        });
        if (chosen === AGAIN) {
          look++;
          iv.forget("web.folder");
          continue;
        }
        const path = chosen === OTHER ? await iv.ask({ id: "web.path", q: t("Folder, as you see it in your FTP program", "Ordner, so wie du ihn in deinem FTP-Programm siehst"), clean: (v) => v.replace(/^\/+|\/+$/g, "") || "." }) : chosen;
        const folder = folders.find((f) => f.path === path) ?? {
          path,
          content: await iv.once("web.content", [login, path], async () => {
            const space = await ssh.openWebspace({ ...login, path }, secrets);
            return space.list().finally(() => space.close());
          }),
        };
        const replace = !isEmpty(folder) && !isOurs(folder);
        if (replace) {
          const ok = await iv.confirm({
            id: `web.replace.${path}`,
            help: t(`${path} is not empty: ${folder.content.slice(0, 8).join(", ")}${folder.content.length > 8 ? ", …" : ""}\nFiles with the same name, above all index.html, are replaced. A website in it is then gone; a placeholder page of your hosting company is fine to replace.`, `${path} ist nicht leer: ${folder.content.slice(0, 8).join(", ")}${folder.content.length > 8 ? ", …" : ""}\nGleichnamige Dateien, vor allem index.html, werden ersetzt. Eine Website darin ist dann weg; eine Platzhalterseite deines Anbieters darf ersetzt werden.`),
            q: t("Use this folder?", "Diesen Ordner verwenden?"),
            def: false,
          });
          if (!ok) {
            iv.forget("web.folder", "web.path", `web.replace.${path}`);
            continue;
          }
        }
        const usual = login.type === "sftp" ? 22 : 21;
        return {
          type: login.type,
          fields: { host, ...(login.port !== usual && { port: login.port }), user, path, ...(login.hostKey && { hostKey: login.hostKey }), ...(replace && { replace }) },
          secrets,
          summary: t(`web space ${host}, folder ${path}`, `Webspace ${host}, Ordner ${path}`),
        };
      }
    } catch (err) {
      if (!(err instanceof DeployError)) throw err;
      iv.info(`✗ ${err.message}\n${t("Please check the details; Enter keeps an entry.", "Bitte prüfe die Angaben; Enter übernimmt eine Eingabe.")}`);
      iv.forget("web.host", "web.user", "web.password", "web.folder", "web.path");
    }
  }
}

type Found = { type: "sftp" | "ftps"; host: string; port: number; user: string; hostKey?: string };

/** SFTP first; many hosting companies allow additional users only FTP over TLS, so that comes second. */
async function connectSomehow(ssh: AskContext["ssh"], at: { host: string; port: number; user: string }, given: boolean, secrets: Record<string, string>): Promise<Found> {
  const attempt = async (login: Found) => {
    const space = await ssh.openWebspace({ ...login, path: "." }, secrets);
    await space.close();
    return login;
  };
  const problems: string[] = [];
  if (at.port !== 21) {
    try {
      return await attempt({ type: "sftp", ...at, hostKey: await ssh.readHostKey(at.host, at.port) });
    } catch (err) {
      if (!(err instanceof DeployError)) throw err;
      problems.push(`SFTP: ${err.message}`);
    }
  }
  if (!given || at.port === 21) {
    try {
      return await attempt({ type: "ftps", ...at, port: 21 });
    } catch (err) {
      if (!(err instanceof DeployError)) throw err;
      problems.push(`FTP: ${err.message}`);
    }
  }
  throw new DeployError(problems.join("\n  "));
}
