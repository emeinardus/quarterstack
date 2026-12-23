// SPDX-License-Identifier: AGPL-3.0-only
import { t } from "../i18n";
import { readJson, SetupAbort, type DatabaseOption } from "../types";

const API = "https://console.neon.tech/api/v2";
const REGIONS: [string, string][] = [
  ["aws-eu-central-1", "Frankfurt"], ["aws-eu-west-2", "London"], ["aws-us-east-1", "Virginia"], ["aws-us-east-2", "Ohio"], ["aws-us-west-2", "Oregon"],
  ["aws-ap-southeast-1", "Singapore"], ["aws-ap-southeast-2", "Sydney"], ["aws-sa-east-1", "São Paulo"], ["azure-gwc", "Frankfurt (Azure)"], ["azure-eastus2", "Virginia (Azure)"], ["azure-westus3", "Arizona (Azure)"],
];

/** Creates a new Neon project with the person's API key, once everything is confirmed. */
export const neon: DatabaseOption = {
  id: "neon",
  label: () => t("In a new database that is created for you at Neon", "In einer neuen Datenbank, die für dich bei Neon angelegt wird"),
  hint: () => t("You need a Neon account and an API key. Is your Neon database there already? Then choose the entry above.", "Du brauchst ein Neon-Konto und einen API-Key. Gibt es deine Neon-Datenbank schon? Dann nimm den Eintrag darüber."),
  needsDisk: false,
  async ask({ iv, fetch, serverless }) {
    let orgs: { id: string; name: string }[] = [];
    const headers = (key: string) => ({ authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json" });
    const key = await iv.secret({
      id: "db.neonkey",
      help: t("Create an API key: https://console.neon.tech/app/settings/api-keys", "API-Key anlegen: https://console.neon.tech/app/settings/api-keys"),
      q: t("Neon API key", "API-Key von Neon"),
      check: async (v) => {
        const res = await iv.once("db.neonorgs", v, async () => {
          const r = await fetch(`${API}/users/me/organizations`, { headers: headers(v) });
          return { status: r.status, orgs: r.ok ? (((await r.json()) as { organizations?: { id: string; name: string }[] }).organizations ?? []) : [] };
        }, (r) => r.status !== 401);
        orgs = res.orgs;
        return res.status === 401 ? t("Neon does not accept this key.", "Neon nimmt diesen Key nicht an.") : null;
      },
    });
    const org = orgs.length > 1 ? await iv.choose({ id: "db.neonorg", q: t("In which Neon organization?", "In welcher Neon-Organisation?"), options: orgs.map((o) => ({ value: o.id, label: o.name })) }) : orgs[0]?.id;
    const region = await iv.choose({ id: "db.neonregion", q: t("Where should the database be?", "Wo soll die Datenbank stehen?"), options: REGIONS.map(([value, label]) => ({ value, label })) });
    const place = REGIONS.find(([r]) => r === region)![1];
    return {
      summary: t(`new Neon database in ${place}`, `neue Neon-Datenbank in ${place}`),
      url: () =>
        iv.once("db.neoncreate", [key, org, region], async () => {
          const body = await readJson(
            await fetch(`${API}/projects`, { method: "POST", headers: headers(key), body: JSON.stringify({ project: { name: "quarterstack", region_id: region, ...(org && { org_id: org }) } }) }),
            t("Creating the Neon database", "Neon-Datenbank anlegen"),
          );
          const uri = body.connection_uris?.[0] as { connection_uri: string; connection_parameters?: { host?: string; pooler_host?: string } } | undefined;
          if (!uri?.connection_uri) throw new SetupAbort(t("Neon did not return a link.", "Neon hat keinen Link zurückgegeben."));
          // Serverless instances open many short connections: use Neon's connection pooler there.
          const p = uri.connection_parameters;
          return serverless && p?.host && p.pooler_host ? uri.connection_uri.replace(p.host, p.pooler_host) : uri.connection_uri;
        }),
    };
  },
};
