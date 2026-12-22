// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";
import { posix } from "node:path";
import { Client, type SFTPWrapper } from "ssh2";
import { DeployError } from "../release";
import type { Webspace } from "./upload";

export interface SftpLogin {
  host: string;
  port: number;
  user: string;
  password?: string;
  privateKey?: string;
  path: string;
  /** SHA256 fingerprint of the server's key, as ssh-keygen -l prints it. */
  hostKey?: string;
}

const fingerprint = (key: Buffer) => `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`;
const NO_SUCH_FILE = 2;

/** Connects only as far as needed to see the server's key; no password is sent. */
export function readHostKey(host: string, port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const client = new Client();
    client.on("error", (err) => reject(new DeployError(`${host}:${port} does not answer as an SFTP server: ${err.message}`)));
    client.connect({
      host,
      port,
      username: "quarterdeck",
      readyTimeout: 20_000,
      hostVerifier: (key: Buffer) => {
        resolve(fingerprint(key));
        return false;
      },
    });
  });
}

export async function openSftp(login: SftpLogin): Promise<Webspace> {
  if (!login.hostKey) {
    throw new DeployError(
      `The key of ${login.host} is not known yet, so nothing was sent. It is ${await readHostKey(login.host, login.port)}.\n` +
        "If that is the key your hosting company names, add it to quarterdeck.yaml as frontend.hostKey.",
    );
  }
  const client = new Client();
  let seen = "";
  await new Promise<void>((resolve, reject) => {
    client.on("ready", () => {
      client.setNoDelay(true); // many small questions and answers; waiting to fill packets makes them slow
      resolve();
    });
    client.on("error", (err) => {
      const wanted = login.hostKey!.replace(/=+$/, "");
      if (seen && seen !== wanted) reject(new DeployError(`${login.host} has a different key than before (${seen}, expected ${wanted}). Nothing was sent. If your hosting company changed servers, update frontend.hostKey.`));
      else if ((err as { level?: string }).level === "client-authentication") reject(new DeployError(`${login.host} does not accept the user name ${login.user} with this password or key.`));
      else reject(new DeployError(`Connecting to ${login.host}:${login.port} failed: ${err.message}`));
    });
    // Some servers ask for the password as a question instead of taking it directly.
    client.on("keyboard-interactive", (_n, _i, _l, prompts, finish) => finish(prompts.map(() => login.password ?? "")));
    client.connect({
      host: login.host,
      port: login.port,
      username: login.user,
      password: login.password,
      privateKey: login.privateKey,
      tryKeyboard: !!login.password,
      readyTimeout: 20_000,
      hostVerifier: (key: Buffer) => (seen = fingerprint(key)) === login.hostKey!.replace(/=+$/, ""),
    });
  });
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
    list: async () => (await call<{ filename: string }[]>("Listing the folder", (done) => sftp.readdir(login.path, done))).map((e) => e.filename).filter((n) => n !== "." && n !== ".."),
    read: (path) => call<Buffer>(`Reading ${path}`, (done) => sftp.readFile(at(path), done)).catch((e) => (missing(e) ? null : Promise.reject(e))),
    write: async (path, data) => {
      await makeFolders(path);
      await call(`Uploading ${path}`, (done) => sftp.writeFile(at(path), Buffer.from(data), { mode: 0o644 }, done));
    },
    remove: (path) => call<void>(`Deleting ${path}`, (done) => sftp.unlink(at(path), done)).catch((e) => (missing(e) ? undefined : Promise.reject(e))),
    close: async () => void client.end(),
  };
}
