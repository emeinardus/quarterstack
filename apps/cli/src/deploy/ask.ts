// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { t } from "../setup/i18n";
import type { Interview } from "../setup/interview";

export const hostKeyField = z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}=?$/, "must look like SHA256:…").optional();

/** A server name, with the port behind a colon when it is an unusual one. */
export async function askHost(iv: Interview, id: string, q: string, help: string, usual: number): Promise<{ host: string; port: number; given: boolean }> {
  const text = await iv.ask({
    id,
    help,
    q,
    clean: (v) => v.replace(/^[a-z]+:\/\//i, "").replace(/\/.*$/, ""),
    check: (v) => (/^[\w.-]+(:\d{1,5})?$/.test(v) ? null : t("That is no server name.", "Das ist kein Servername.")),
  });
  const [host, port] = text.split(":") as [string, string?];
  return { host, port: port ? Number(port) : usual, given: !!port };
}
