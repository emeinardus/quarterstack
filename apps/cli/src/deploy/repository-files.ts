// SPDX-License-Identifier: AGPL-3.0-only
import { stringify } from "yaml";
import { backendOf, parseSpec, type PlaceSpec } from "./spec";

/**
 * The files of an operations repository. They hold no logic: get-qd.sh fetches the qd of the version named in
 * quarterdeck.yaml, which does the work. So these files never have to change with a new version.
 */

const CHECKOUT = "actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0";
const SETUP_NODE = "actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0";
const UPLOAD_PAGES = "actions/upload-pages-artifact@184611a949513b20f61dfa428290541c8711cfdf # v5.0.1";
const DEPLOY_PAGES = "actions/deploy-pages@368f82528645a54fb793d4d04e342629a3f51346 # v5.0.1";

const GET_QD = `#!/bin/sh
# Downloads the qd program of the version named in quarterdeck.yaml and checks it.
set -eu
value() { sed -nE "s/^$1:[[:space:]]*[\\"']?([^\\"'[:space:]#]+).*/\\1/p" quarterdeck.yaml | head -n 1; }
version=$(value version)
source=$(value source)
[ "$version" = edge ] && tag=edge || tag="v$version"
release="repos/\${source:-__SOURCE__}/releases/tags/$tag"
for file in qd.cjs SHA256SUMS; do
  url=$(gh api "$release" --jq ".assets[] | select(.name == \\"$file\\") | .url")
  gh api "$url" -H "Accept: application/octet-stream" > "$file"
done
grep ' qd.cjs$' SHA256SUMS | sha256sum --check --quiet -
`;

const steps = (run: string) => `    steps:
      - uses: ${CHECKOUT}
        with:
          persist-credentials: false
      - uses: ${SETUP_NODE}
        with:
          node-version: 22
      - run: sh .github/get-qd.sh
        env:
          GH_TOKEN: \${{ secrets.QUARTERDECK_TOKEN || github.token }}
${run}`;

function deployWorkflow(pages: boolean): string {
  return `name: Deploy

# Brings the web app and the backend to what quarterdeck.yaml says.
on:
  push:
    paths: [quarterdeck.yaml, "deploy-*.sh"]
  workflow_dispatch:

permissions:
  contents: read
${pages ? "  pages: write\n  id-token: write\n" : ""}
concurrency: deploy

jobs:
  deploy:
    if: github.ref_name == github.event.repository.default_branch
    runs-on: ubuntu-latest
${pages ? "    environment: github-pages\n" : ""}${steps(`      - run: node qd.cjs deploy
        env:
          QD_SECRETS: \${{ toJSON(secrets) }}
`)}${
    pages
      ? `      - uses: ${UPLOAD_PAGES}
        with:
          path: site
      - uses: ${DEPLOY_PAGES}
`
      : ""
  }`;
}

const UPDATE = `name: Update

# Looks for a new version once a day and proposes it as a pull request. Merging it deploys it.
on:
  schedule:
    - cron: "__MINUTE__ 5 * * *"
  workflow_dispatch:

permissions:
  contents: write
  pull-requests: write

jobs:
  update:
    runs-on: ubuntu-latest
${steps(`      - run: node qd.cjs update --pull-request
        env:
          GH_TOKEN: \${{ github.token }}
          QD_SECRETS: \${{ toJSON(secrets) }}
`)}`;

const JOBS = `name: Background jobs

# The backend runs only while it is asked something. This calls the daily digest and the usage numbers once an hour.
# In a private repository this uses about 750 of your free minutes a month. Any other cron service works as well.
on:
  schedule:
    - cron: "__MINUTE__ * * * *"
  workflow_dispatch:

permissions:
  contents: read

jobs:
  jobs:
    runs-on: ubuntu-latest
${steps(`      - run: node qd.cjs jobs
        env:
          CRON_SECRET: \${{ secrets.CRON_SECRET }}
`)}`;

export interface RepositorySpec {
  version: string;
  source: string;
  /** Leave the source out of the file when it is the usual one. */
  usualSource: string;
  frontend: PlaceSpec;
  backend: PlaceSpec;
  settings: Record<string, string>;
  /** Scripts of the chosen places. */
  extra?: Record<string, string>;
}

function readme(s: RepositorySpec): string {
  return `# Quarterdeck instance

This repository runs one [Quarterdeck](https://github.com/${s.source}): ${s.frontend.url}
It holds no program code, only which version runs where (\`quarterdeck.yaml\`). Passwords and keys are under
*Settings → Secrets and variables → Actions*.

- **Change something:** edit \`quarterdeck.yaml\`. Saving it deploys.
- **Update:** merge the pull request that appears when there is a new version.
- **Go back:** enter the earlier version in \`quarterdeck.yaml\`.
- **Deploy again:** *Actions → Deploy → Run workflow*, for example after changing a secret.

---

Dieses Repository betreibt ein Quarterdeck. Es enthält keinen Programmcode, nur welche Version wo läuft
(\`quarterdeck.yaml\`). Passwörter und Schlüssel liegen unter *Settings → Secrets and variables → Actions*.

- **Etwas ändern:** \`quarterdeck.yaml\` bearbeiten. Speichern veröffentlicht die Änderung.
- **Aktualisieren:** den Pull Request annehmen, der bei einer neuen Version erscheint.
- **Zurückgehen:** die frühere Version in \`quarterdeck.yaml\` eintragen.
- **Erneut veröffentlichen:** *Actions → Deploy → Run workflow*, zum Beispiel nach einem geänderten Secret.
`;
}

/** quarterdeck.yaml comes last: committing it starts the first deployment. */
export function repositoryFiles(s: RepositorySpec, minute = Math.floor(Math.random() * 50) + 5): [string, string][] {
  const { version, source, usualSource, frontend, backend, settings, extra = {} } = s;
  const yaml = stringify({ version, ...(source !== usualSource && { source }), frontend, backend, ...(Object.keys(settings).length && { settings }) }, { lineWidth: 0 });
  const files: [string, string][] = [
    ["README.md", readme(s)],
    [".github/get-qd.sh", GET_QD.replace("__SOURCE__", usualSource)],
    [".github/workflows/update.yml", UPDATE.replace("__MINUTE__", String(minute))],
  ];
  const spec = parseSpec(yaml);
  if (!backendOf(spec).keepsRunning(spec.backend)) files.push([".github/workflows/jobs.yml", JOBS.replace("__MINUTE__", String(minute))]);
  files.push(...Object.entries(extra));
  files.push([".github/workflows/deploy.yml", deployWorkflow(frontend.type === "github-pages")]);
  files.push(["quarterdeck.yaml", `# What runs here. Saving this file deploys it. No passwords or keys in here: they are repository secrets.\n${yaml}`]);
  return files;
}
