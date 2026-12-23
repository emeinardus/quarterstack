// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";
import { Client } from "ssh2";
import type { SshLogin } from "./adapter";
import { t } from "../setup/i18n";
import { DeployError } from "./release";

const fingerprint = (key: Buffer) => `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`;

/** Connects only as far as needed to see the server's key; no password is sent. */
export function readHostKey(host: string, port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const client = new Client();
    client.on("error", (err) => reject(new DeployError(t(`${host} does not answer there (port ${port}): ${err.message}`, `${host} antwortet dort nicht (Port ${port}): ${err.message}`))));
    client.connect({
      host,
      port,
      username: "quarterstack",
      readyTimeout: 20_000,
      hostVerifier: (key: Buffer) => {
        resolve(fingerprint(key));
        return false;
      },
    });
  });
}

/** `field` is where the key belongs in quarterstack.yaml, for the messages. */
export async function connectSsh(login: SshLogin, field: string): Promise<Client> {
  if (!login.hostKey) {
    throw new DeployError(
      `The key of ${login.host} is not known yet, so nothing was sent. It is ${await readHostKey(login.host, login.port)}.\n` +
        `If that is the key your provider names, add it to quarterstack.yaml as ${field}.`,
    );
  }
  const wanted = login.hostKey.replace(/=+$/, "");
  const client = new Client();
  let seen = "";
  await new Promise<void>((resolve, reject) => {
    client.on("ready", () => {
      client.setNoDelay(true); // many small questions and answers; waiting to fill packets makes them slow
      resolve();
    });
    client.on("error", (err) => {
      if (seen && seen !== wanted) reject(new DeployError(`${login.host} has a different key than before (${seen}, expected ${wanted}). Nothing was sent. If your provider changed servers, update ${field}.`));
      else if ((err as { level?: string }).level === "client-authentication") reject(new DeployError(t(`${login.host} does not accept the user name ${login.user} with this ${login.privateKey ? "key" : "password"}.`, `${login.host} nimmt den Benutzernamen ${login.user} mit diesem ${login.privateKey ? "Schlüssel" : "Passwort"} nicht an.`)));
      else reject(new DeployError(t(`Connecting to ${login.host}:${login.port} failed: ${err.message}`, `Keine Verbindung zu ${login.host}:${login.port}: ${err.message}`)));
    });
    // Some servers ask for the password as a question instead of taking it directly.
    client.on("keyboard-interactive", (_n, _i, _l, prompts, finish) => finish(prompts.map(() => login.password ?? "")));
    try {
      client.connect({
        host: login.host,
        port: login.port,
        username: login.user,
        password: login.password,
        privateKey: login.privateKey,
        tryKeyboard: !!login.password,
        readyTimeout: 20_000,
        hostVerifier: (key: Buffer) => (seen = fingerprint(key)) === wanted,
      });
    } catch (err) {
      reject(new DeployError(`The private key cannot be read: ${(err as Error).message}`));
    }
  });
  return client;
}

/** Runs a command; `input` goes to its standard input, so nothing secret shows up in the server's process list. */
export function exec(client: Client, command: string, input = ""): Promise<string> {
  return new Promise((resolve, reject) => {
    client.exec(command, (err, stream) => {
      if (err) return reject(new DeployError(`The server runs no commands over SSH: ${err.message}`));
      let out = "";
      let all = "";
      stream.on("data", (d: Buffer) => ((out += d), (all += d)));
      stream.stderr.on("data", (d: Buffer) => (all += d));
      stream.on("close", (code: number | null) => (code === 0 ? resolve(out.trim()) : reject(new DeployError(all.trim().slice(-1500) || `exit code ${code}`))));
      stream.end(input);
    });
  });
}

/** For the wizard: connect, run one command, hang up. */
export async function runOnce(login: SshLogin, command: string): Promise<string> {
  const client = await connectSsh(login, "hostKey");
  try {
    return await exec(client, command);
  } finally {
    client.end();
  }
}
