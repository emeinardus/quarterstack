// SPDX-License-Identifier: AGPL-3.0-only
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { updateEnvFile } from "@quarterstack/config";
import { z } from "zod";
import { t } from "../../setup/i18n";
import { backend } from "../adapter";
import { runScript, workFolder, writeFiles } from "../script";

export const BACKEND_SCRIPT = `#!/bin/sh
# Puts the backend online. Called by the Deploy workflow; exit code 0 means it worked.
# Afterwards the workflow checks that the new version answers under backend.url.
#
#   QS_VERSION     the version, e.g. 1.4.0
#   QS_IMAGE       container image of this version (listens on port 8080)
#   QS_FUNCTIONS   folder with the backend for function platforms: api/index.js exports a Node handler (req, res)
#   QS_ENV_FILE    file with the complete configuration as KEY=value, secrets included
#                  (values with special characters are in double quotes)
#   QS_ENV_JSON    the same as a JSON object
#   QS_SITE        folder with the web app, only with frontend.type: backend
#
# Every repository secret is there under its own name, so tokens of your platform are too.
set -eu

echo "Fill in deploy-backend.sh first." >&2
exit 1

# Examples, one is enough:
#
# Fly.io (secret FLY_API_TOKEN)
#   jq -r 'to_entries[] | "\\(.key)=\\(.value)"' "$QS_ENV_JSON" | flyctl secrets import --app my-app --stage
#   flyctl deploy --app my-app --image "$QS_IMAGE"
#
# Azure Container Apps (signed in with az login)
#   az containerapp update --name my-app --resource-group my-group --image "$QS_IMAGE"
#
# Kubernetes (secret with a kubeconfig)
#   jq '{apiVersion: "v1", kind: "Secret", metadata: {name: "quarterstack"}, stringData: .}' "$QS_ENV_JSON" | kubectl apply -f -
#   kubectl set image deployment/quarterstack quarterstack="$QS_IMAGE"
`;

/** The way to every system that has no file of its own here: a script in the person's repository. */
export const script = backend({
  type: "script",
  label: () => t("Something else", "Etwas anderes"),
  hint: () => t("AWS, Azure, Google Cloud, Kubernetes, Fly and so on. You write the command for it into a prepared script.", "AWS, Azure, Google Cloud, Kubernetes, Fly und so weiter. Den Befehl dafür trägst du in ein vorbereitetes Skript ein."),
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
    const envFile = join(dir, "quarterstack.env");
    writeFileSync(envFile, updateEnvFile("", env), { mode: 0o600 });
    const envJson = join(dir, "quarterstack.json");
    writeFileSync(envJson, JSON.stringify(env), { mode: 0o600 });
    chmodSync(dir, 0o700);
    writeFiles(join(dir, "functions"), await functionBundle());
    if (site) writeFiles(join(dir, "site"), site);
    await runScript(spec.run, secrets, { QS_VERSION: release.version, QS_IMAGE: image, QS_FUNCTIONS: join(dir, "functions"), QS_ENV_FILE: envFile, QS_ENV_JSON: envJson, ...(site && { QS_SITE: join(dir, "site") }) });
    return {};
  },

  async ask({ iv }) {
    const kind = await iv.choose({
      id: "script.kind",
      q: t("What do you start there?", "Was startest du dort?"),
      options: [
        { value: "container", label: t("A container that keeps running", "Einen Container, der dauerhaft läuft") },
        { value: "function", label: t("A function that sleeps between requests", "Eine Funktion, die zwischen den Anfragen schläft"), hint: t("For example AWS Lambda or Azure Functions.", "Zum Beispiel AWS Lambda oder Azure Functions.") },
      ],
    });
    iv.info(t("Your repository gets deploy-backend.sh with examples. The first deployment stops there until you have filled it in.", "Dein Repository bekommt deploy-backend.sh mit Beispielen. Die erste Veröffentlichung hält dort an, bis du es ausgefüllt hast."));
    return { fields: kind === "function" ? { keepsRunning: false } : {}, secrets: {}, files: { "deploy-backend.sh": BACKEND_SCRIPT }, summary: t("your script deploy-backend.sh", "dein Skript deploy-backend.sh") };
  },
});
