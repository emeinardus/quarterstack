// SPDX-License-Identifier: AGPL-3.0-only
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { updateEnvFile } from "@quarterdeck/config";
import type { BackendTarget } from "../types";

/**
 * Any platform without its own plugin (AWS, Azure, Google Cloud, Fly, Render, Railway, Kubernetes, ...):
 * run the Docker image there and enter the variables in the platform. The wizard writes them to a
 * separate file for importing; nothing is sent anywhere.
 */
export const platform: BackendTarget = {
  id: "platform",
  label: "Other platform (AWS, Azure, Google Cloud, Kubernetes, ...) – I enter the variables there",
  serverless: true,
  servesWebApp: true,
  async prepare({ prompt }) {
    const api = await prompt.ask("Address the backend will have there, if known (e.g. https://api.example.org)", "");
    return { apiUrl: api ? `${api.replace(/\/+$/, "")}/api` : undefined, apply: async (values, { envFile }) => {
    const file = join(dirname(envFile), "quarterdeck.platform.env");
    writeFileSync(file, updateEnvFile("# Import these variables into your platform, then delete this file.\n", values), { mode: 0o600 });
    return [
      `Wrote ${file} (mode 600). It contains secrets: import it into your platform's environment variables or secret store, then delete it.`,
      "Run the image built from deploy/docker/Dockerfile there (container services), or wrap apps/api/dist/serverless.js for a function platform.",
    ];
    } };
  },
};
