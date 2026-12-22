// SPDX-License-Identifier: AGPL-3.0-only
import { posix } from "node:path";
import { Readable, Writable } from "node:stream";
import { Client, FTPError } from "basic-ftp";
import { t } from "../setup/i18n";
import { DeployError } from "./release";
import type { Webspace } from "./upload";

export interface FtpsLogin {
  host: string;
  port: number;
  user: string;
  password: string;
  path: string;
  /** A certificate authority to accept in addition; the tests use it. */
  ca?: string;
}

/** FTP over TLS ("FTPES"). Plain FTP is not offered: it would send the password readable. */
export async function openFtps(login: FtpsLogin): Promise<Webspace> {
  const client = new Client(30_000);
  let root: string;
  try {
    await client.access({ host: login.host, port: login.port, user: login.user, password: login.password, secure: true, secureOptions: login.ca ? { ca: login.ca } : undefined });
    await client.cd(login.path);
    root = await client.pwd();
  } catch (err) {
    client.close();
    const e = err as Error & { code?: unknown };
    if (err instanceof FTPError && err.code === 530) throw new DeployError(t(`${login.host} does not accept the user name ${login.user} with this password.`, `${login.host} nimmt den Benutzernamen ${login.user} mit diesem Passwort nicht an.`));
    if (err instanceof FTPError && err.code === 550) throw new DeployError(`The folder ${login.path} does not exist on ${login.host}.`);
    if (/CERT|certificate|altnames/i.test(`${String(e.code)} ${e.message}`)) throw new DeployError(t(`The certificate of ${login.host} does not match (${e.message}). Use the server name your hosting company gives, not your own domain or an IP address.`, `Das Zertifikat von ${login.host} passt nicht (${e.message}). Nimm den Servernamen, den dein Anbieter nennt, nicht deine eigene Domain oder eine IP-Adresse.`));
    throw new DeployError(t(`Connecting to ${login.host}:${login.port} failed: ${e.message}`, `Keine Verbindung zu ${login.host}:${login.port}: ${e.message}`));
  }
  const at = (path: string) => posix.join(root, path);
  const named = async <T>(what: string, run: () => Promise<T>) => {
    try {
      return await run();
    } catch (err) {
      throw new DeployError(`${what} failed: ${(err as Error).message}`);
    }
  };
  return {
    list: async (folder = ".") => {
      const entries = await client.list(at(folder)).catch((e: Error) => (folder === "." ? Promise.reject(new DeployError(`Listing the folder failed: ${e.message}`)) : []));
      return entries.map((f) => f.name).filter((n) => n !== "." && n !== "..");
    },
    read: async (path) => {
      const chunks: Buffer[] = [];
      try {
        await client.downloadTo(new Writable({ write: (c: Buffer, _e, done) => (chunks.push(c), done()) }), at(path));
        return Buffer.concat(chunks);
      } catch (err) {
        if (err instanceof FTPError && err.code === 550) return null;
        throw new DeployError(`Reading ${path} failed: ${(err as Error).message}`);
      }
    },
    write: (path, data) =>
      named(`Uploading ${path}`, async () => {
        await client.ensureDir(posix.dirname(at(path)));
        await client.uploadFrom(Readable.from([Buffer.from(data)]), at(path));
      }),
    remove: (path) => named(`Deleting ${path}`, async () => void (await client.remove(at(path), true))),
    close: async () => client.close(),
  };
}
