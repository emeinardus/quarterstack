// SPDX-License-Identifier: AGPL-3.0-only
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { updateEnvFile } from "@quarterdeck/config";
import { z } from "zod";
import { backend } from "../adapter";
import { runScript, workFolder, writeFiles } from "../script";

export const BACKEND_SCRIPT = `#!/bin/sh
# Puts the backend online. Called by the Deploy workflow; exit code 0 means it worked.
# Afterwards the workflow checks that the new version answers under backend.url.
#
#   QD_VERSION     the version, e.g. 1.4.0
#   QD_IMAGE       container image of this version (listens on port 8080)
#   QD_FUNCTIONS   folder with the backend for function platforms: api/index.js exports a Node handler (req, res)
#   QD_ENV_FILE    file with the complete configuration as KEY=value, secrets included
#                  (values with special characters are in double quotes)
#   QD_ENV_JSON    the same as a JSON object
#   QD_SITE        folder with the web app, only with frontend.type: backend
#
# Every repository secret is there under its own name, so tokens of your platform are too.
set -eu

echo "Fill in deploy-backend.sh first." >&2
exit 1

# Examples, one is enough:
#
# Fly.io (secret FLY_API_TOKEN)
#   jq -r 'to_entries[] | "\\(.key)=\\(.value)"' "$QD_ENV_JSON" | flyctl secrets import --app my-app --stage
#   flyctl deploy --app my-app --image "$QD_IMAGE"
#
# Azure Container Apps (signed in with az login)
#   az containerapp update --name my-app --resource-group my-group --image "$QD_IMAGE"
#
# Kubernetes (secret with a kubeconfig)
#   jq '{apiVersion: "v1", kind: "Secret", metadata: {name: "quarterdeck"}, stringData: .}' "$QD_ENV_JSON" | kubectl apply -f -
#   kubectl set image deployment/quarterdeck quarterdeck="$QD_IMAGE"
`;

/** The way to every system that has no file of its own here: a script in the person's repository. */
export const script = backend({
  type: "script",
  label: "Any other system (AWS, Azure, Google Cloud, Kubernetes, Fly, ...): a script in your repository that you fill in",
  fields: {
    run: z.string().min(1).default("sh deploy-backend.sh"),
    /** false for function platforms: digest and usage are then called from outside. */
    keepsRunning: z.boolean().default(true),
  },
  servesWebApp: true,
  keepsRunning: (spec) => spec.keepsRunning,

  async deploy({ spec, env, image, release, secrets, check, functionBundle, site }) {
    check(new Set());
    const dir = workFolder();
    const envFile = join(dir, "quarterdeck.env");
    writeFileSync(envFile, updateEnvFile("", env), { mode: 0o600 });
    const envJson = join(dir, "quarterdeck.json");
    writeFileSync(envJson, JSON.stringify(env), { mode: 0o600 });
    chmodSync(dir, 0o700);
    writeFiles(join(dir, "functions"), await functionBundle());
    if (site) writeFiles(join(dir, "site"), site);
    await runScript(spec.run, secrets, { QD_VERSION: release.version, QD_IMAGE: image, QD_FUNCTIONS: join(dir, "functions"), QD_ENV_FILE: envFile, QD_ENV_JSON: envJson, ...(site && { QD_SITE: join(dir, "site") }) });
    return {};
  },

  async ask({ prompt }) {
    const keepsRunning = await prompt.confirm("Does it run containers that stay up (not functions that sleep between requests)?", true);
    prompt.out("The repository gets deploy-backend.sh with examples. The first deployment stops there until you have filled it in.");
    return { fields: keepsRunning ? {} : { keepsRunning }, secrets: {}, files: { "deploy-backend.sh": BACKEND_SCRIPT } };
  },
});
