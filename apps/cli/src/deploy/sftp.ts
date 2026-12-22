// SPDX-License-Identifier: AGPL-3.0-only
import { posix } from "node:path";
import type { SFTPWrapper } from "ssh2";
import type { SshLogin } from "./adapter";
import { DeployError } from "./release";
import { connectSsh } from "./ssh";
import type { Webspace } from "./upload";

const NO_SUCH_FILE = 2;

export async function openSftp(login: SshLogin & { path: string }): Promise<Webspace> {
  const client = await connectSsh(login, "frontend.hostKey");
  const sftp = await new Promise<SFTPWrapper>((resolve, reject) => client.sftp((err, s) => (err ? reject(new DeployError(`${login.host} offers no SFTP: ${err.message}`)) : resolve(s))));
  const at = (path: string) => posix.join(login.path, path);
  const call = <T>(what: string, run: (done: (err: Error | null | undefined, value?: T) => void) => void) =>
    new Promise<T>((resolve, reject) => run((err, value) => (err ? reject(Object.assign(new DeployError(`${what} failed: ${err.message}`), { code: (err as { code?: number }).code })) : resolve(value as T))));
  const missing = (err: unknown) => (err as { code?: number }).code === NO_SUCH_FILE;

  try {
    await call("Opening", (done) => sftp.readdir(login.path, done));
  } catch (err) {
    client.end();
    throw new DeployError(missing(err) ? `The folder ${login.path} does not exist on ${login.host}.` : (err as Error).message);
  }

  const made = new Set<string>(["."]);
  const makeFolders = async (path: string) => {
    const parts = posix.dirname(path).split("/");
    for (let i = 1; i <= parts.length; i++) {
      const dir = parts.slice(0, i).join("/");
      if (made.has(dir)) continue;
      const exists = await call("Looking up a folder", (done) => sftp.stat(at(dir), done)).then(() => true, (e) => (missing(e) ? false : Promise.reject(e)));
      if (!exists) await call(`Creating ${dir}`, (done) => sftp.mkdir(at(dir), done));
      made.add(dir);
    }
  };

  return {
    list: async (folder = ".") => {
      const entries = await call<{ filename: string }[]>("Listing the folder", (done) => sftp.readdir(at(folder), done)).catch((e) => (folder === "." ? Promise.reject(e) : []));
      return entries.map((e) => e.filename).filter((n) => n !== "." && n !== "..");
    },
    read: (path) => call<Buffer>(`Reading ${path}`, (done) => sftp.readFile(at(path), done)).catch((e) => (missing(e) ? null : Promise.reject(e))),
    write: async (path, data) => {
      await makeFolders(path);
      await call(`Uploading ${path}`, (done) => sftp.writeFile(at(path), Buffer.from(data), { mode: 0o644 }, done));
    },
    remove: (path) => call<void>(`Deleting ${path}`, (done) => sftp.unlink(at(path), done)).catch((e) => (missing(e) ? undefined : Promise.reject(e))),
    close: async () => void client.end(),
  };
}
