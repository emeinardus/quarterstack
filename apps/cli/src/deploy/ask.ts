// SPDX-License-Identifier: AGPL-3.0-only
import { utils } from "ssh2";
import { z } from "zod";
import { SetupAbort } from "../setup/types";
import type { AskContext, SshLogin } from "./adapter";
import { DeployError } from "./release";

export const hostKeyField = z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}=?$/, "must look like SHA256:…").optional();

export async function askPort({ prompt }: AskContext, def: number): Promise<number> {
  for (;;) {
    const n = Number(await prompt.ask("Port", String(def)));
    if (Number.isInteger(n) && n > 0 && n < 65536) return n;
    prompt.out("That is not a port.");
  }
}

/** Shows the server's key once; from then on a deployment stops when it changes. */
export async function askHostKey({ prompt, ssh }: AskContext, host: string, port: number): Promise<string> {
  const hostKey = await ssh.readHostKey(host, port);
  prompt.out(`Key of the server: ${hostKey}`);
  if (!(await prompt.confirm("Trust this server? Later deployments stop when the key changes", true))) throw new SetupAbort("Nothing was changed.");
  return hostKey;
}

/** Asks again until the login works, so one typo does not throw away everything entered before. */
export async function untilItWorks<T>({ prompt }: AskContext, run: () => Promise<T>): Promise<T> {
  for (;;) {
    try {
      return await run();
    } catch (err) {
      if (!(err instanceof DeployError)) throw err;
      prompt.out(`${err.message}\nPlease enter it again.`);
    }
  }
}

/** Host, user and key or password of a server, tried out at once. `prefix` names the secrets. */
export function askSshServer(ctx: AskContext, prefix: "BACKEND" | "FRONTEND", check: (ctx: AskContext, login: SshLogin) => Promise<void>) {
  const { prompt } = ctx;
  return untilItWorks(ctx, async () => {
    const host = await prompt.ask("Server name or IP address");
    const port = await askPort(ctx, 22);
    const hostKey = await askHostKey(ctx, host, port);
    const user = await prompt.ask("User name");
    const how = await prompt.choose("How does the deployment sign in?", [
      { value: "key", label: "With a new SSH key made only for this (recommended)" },
      { value: "password", label: "With the user's password" },
    ]);
    const secrets: Record<string, string> = {};
    if (how === "key") {
      const pair = utils.generateKeyPairSync("ed25519", { comment: "quarterdeck-deployment" });
      prompt.out(`Add this line to ~/.ssh/authorized_keys of ${user} on the server:\n\n${pair.public.trim()}\n`);
      await prompt.ask("Press Enter when it is there");
      secrets[`${prefix}_SSH_KEY`] = pair.private;
    } else secrets[`${prefix}_PASSWORD`] = await prompt.secret("Password");
    await check(ctx, { host, port, user, hostKey, privateKey: secrets[`${prefix}_SSH_KEY`], password: secrets[`${prefix}_PASSWORD`] });
    return { fields: { host, ...(port !== 22 && { port }), user, hostKey }, secrets };
  });
}
