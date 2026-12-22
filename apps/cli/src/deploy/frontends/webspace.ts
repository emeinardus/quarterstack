// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { frontend, need, type Answers, type AskContext, type SshLogin } from "../adapter";
import { askHostKey, askPort, hostKeyField, untilItWorks } from "../ask";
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

const webspace = <S extends typeof sftpFields | typeof ftpsFields>(type: "sftp" | "ftps", label: string, fields: S) =>
  frontend({
    type,
    label,
    fields,
    kind: "webspace",
    live: true,
    async deploy(site, { spec, secrets, release, out }) {
      const s = spec as unknown as Login & { replace: boolean };
      const space = await openWebspace({ ...s, type }, secrets);
      try {
        const r = await uploadSite(space, site, release.version, s.replace);
        out(`Web app: ${r.uploaded} files uploaded, ${r.unchanged} unchanged, ${r.removed} old ones deleted.`);
      } finally {
        await space.close();
      }
    },
    ask: (ctx) => askWebspace(ctx, type) as Promise<Answers<S>>,
  });

export const sftp = webspace("sftp", "Web space or server, over SFTP", sftpFields);
export const ftps = webspace("ftps", "Web space, over encrypted FTP (FTPS, FTPES)", ftpsFields);

function askWebspace(ctx: AskContext, type: "sftp" | "ftps"): Promise<Answers> {
  const { prompt, ssh } = ctx;
  return untilItWorks(ctx, async () => {
    const host = await prompt.ask("Server name, as your hosting company gives it");
    const port = await askPort(ctx, type === "sftp" ? 22 : 21);
    const hostKey = type === "sftp" ? await askHostKey(ctx, host, port) : undefined;
    const user = await prompt.ask("User name");
    const secrets = { FRONTEND_PASSWORD: await prompt.secret("Password") };
    const login: Partial<SshLogin> & { type: string } = { type, host, port, user, ...(hostKey && { hostKey }) };
    const names = await list(ssh, { ...login, path: "." }, secrets);
    if (names.length) prompt.out(`Found there: ${names.slice(0, 20).join(", ")}`);
    const usual = ["httpdocs", "public_html", "htdocs", "html"].find((n) => names.includes(n)) ?? ".";
    for (;;) {
      const path = await prompt.ask("Folder the address of the web app points to (document root)", usual);
      let there: string[];
      try {
        there = await list(ssh, { ...login, path }, secrets);
      } catch (err) {
        if (!(err instanceof DeployError)) throw err;
        prompt.out(err.message);
        continue;
      }
      const replace = there.length > 0 && !there.includes(".quarterdeck.json");
      if (replace) {
        prompt.out(`This folder is not empty: ${there.slice(0, 20).join(", ")}`);
        if (!(await prompt.confirm("Use it anyway? Files with the same name, such as index.html, are replaced; others stay", false))) continue;
      }
      return { fields: { host, ...(port !== (type === "sftp" ? 22 : 21) && { port }), user, path, ...(hostKey && { hostKey }), ...(replace && { replace }) }, secrets };
    }
  });
}

async function list(ssh: AskContext["ssh"], login: Record<string, unknown>, secrets: Record<string, string>) {
  const space = await ssh.openWebspace(login, secrets);
  return space.list().finally(() => space.close());
}

