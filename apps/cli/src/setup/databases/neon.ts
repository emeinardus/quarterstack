// SPDX-License-Identifier: AGPL-3.0-only
import { readJson, SetupAbort, type DatabaseOption } from "../types";

const API = "https://console.neon.tech/api/v2";
export const NEON_REGIONS = [
  "aws-us-east-1", "aws-us-east-2", "aws-us-west-2", "aws-eu-central-1", "aws-eu-west-2",
  "aws-ap-southeast-1", "aws-ap-southeast-2", "aws-sa-east-1", "azure-eastus2", "azure-westus3", "azure-gwc",
];

/** Creates a new Neon project with the person's API key and returns its connection string. */
export const neon: DatabaseOption = {
  id: "neon",
  label: "Neon – create a new PostgreSQL database (needs a Neon API key)",
  serverlessCapable: true,
  async collect({ prompt, fetch }, target) {
    prompt.out("Create an API key at https://console.neon.tech/app/settings/api-keys");
    const key = await prompt.secret("Neon API key");
    if (!key) throw new SetupAbort("A Neon API key is required.");
    const name = await prompt.ask("Neon project name", "quarterdeck");
    const region = await prompt.choose("Neon region", NEON_REGIONS.map((r) => ({ value: r, label: r })));
    const headers = { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json" };
    const body = await readJson(
      await fetch(`${API}/projects`, { method: "POST", headers, body: JSON.stringify({ project: { name, region_id: region } }) }),
      "Creating the Neon project",
    );
    const uri = body.connection_uris?.[0] as { connection_uri: string; connection_parameters?: { host?: string; pooler_host?: string } } | undefined;
    if (!uri?.connection_uri) throw new SetupAbort("Neon did not return a connection string.");
    prompt.out(`Created Neon project ${body.project?.id ?? name} in ${region}.`);
    // Serverless instances open many short connections: use Neon's connection pooler there.
    const p = uri.connection_parameters;
    if (target.serverless && p?.host && p.pooler_host) return uri.connection_uri.replace(p.host, p.pooler_host);
    return uri.connection_uri;
  },
};
