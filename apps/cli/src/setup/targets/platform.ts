// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseEnvFile, updateEnvFile } from "@quarterdeck/config";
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
  keepsRunning: true, // the image; for a function platform see the last line of `apply`
  async prepare({ prompt, envFile }) {
    const file = join(dirname(envFile), "quarterdeck.platform.env");
    // Not deleted yet: probably the wizard is run again for the same instance.
    const existing = existsSync(file) ? parseEnvFile(readFileSync(file, "utf8")) : {};
    const api = await prompt.ask("Address the backend will have there, if known (e.g. https://api.example.org)", "");
    return { existing, apiUrl: api ? `${api.replace(/\/+$/, "")}/api` : undefined, apply: async (values) => {
    writeFileSync(file, updateEnvFile("# Import these variables into your platform, then delete this file.\n", values), { mode: 0o600 });
    return [
      `Wrote ${file} (mode 600). It contains secrets: import it into your platform's environment variables or secret store, then delete it.`,
      "Does an instance run there already? Then leave its SESSION_SECRET and ENCRYPTION_KEY as they are: with other keys the stored tokens are lost.",
      "Run the image built from deploy/docker/Dockerfile there (container services), or wrap apps/api/dist/serverless.js for a function platform.",
      "Function platforms do not run in the background: there, also set SCHEDULER=off and a CRON_SECRET (at least 24 characters) and let a cron call the instance (docs: Notifications, Cloud usage).",
    ];
    } };
  },
};
