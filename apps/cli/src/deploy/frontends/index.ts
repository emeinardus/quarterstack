// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { frontend, type Frontend } from "../adapter";
import { runScript, workFolder, writeFiles } from "../script";
import { ftps, sftp } from "./webspace";

const nothingToAsk = async () => ({ fields: {}, secrets: {} });

/** Served by the backend itself: one address, nothing else to host. Only for backends with `servesWebApp`. */
export const WITH_BACKEND = "backend";
const withBackend = frontend({ type: WITH_BACKEND, label: "Together with the backend, under one address", fields: {}, kind: "folder", live: true, ask: nothingToAsk });

/** The workflow has extra steps for it, see repository-files.ts. */
const pages = frontend({
  type: "github-pages",
  label: "GitHub Pages, under a domain of your own",
  limits: "In a private repository only with a paid GitHub plan. Sends no security headers.",
  fields: { path: z.string().min(1).default("site") },
  kind: "github-pages",
  live: false,
  deploy: async (site, { spec, out }) => {
    writeFiles(spec.path, site);
    out(`Web app: written to ${spec.path}/.`);
  },
  ask: nothingToAsk,
});

export const FRONTEND_SCRIPT = `#!/bin/sh
# Puts the web app online. Called by the Deploy workflow; exit code 0 means it worked.
# Afterwards the workflow opens frontend.url and checks it.
#
#   QD_VERSION   the version, e.g. 1.4.0
#   QD_SITE      folder with the finished files, for any web server that answers unknown addresses with index.html
#
# Every repository secret is there under its own name.
set -eu

echo "Fill in deploy-frontend.sh first." >&2
exit 1

# Examples, one is enough:
#
# Cloudflare Pages (secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID)
#   npx wrangler pages deploy "$QD_SITE" --project-name my-project --branch main
#
# Netlify (secrets NETLIFY_AUTH_TOKEN and NETLIFY_SITE_ID; needs a file _redirects with: /* /index.html 200)
#   npx netlify-cli deploy --prod --dir "$QD_SITE"
#
# A bucket (AWS access keys as secrets)
#   aws s3 sync "$QD_SITE" s3://my-bucket --delete
`;

const script = frontend({
  type: "script",
  label: "Any other place (Cloudflare, Netlify, a bucket, ...): a script in your repository that you fill in",
  fields: { run: z.string().min(1).default("sh deploy-frontend.sh") },
  kind: "folder",
  live: true,
  async deploy(site, { spec, release, secrets }) {
    const dir = workFolder();
    writeFiles(dir, site);
    await runScript(spec.run, secrets, { QD_VERSION: release.version, QD_SITE: dir });
  },
  async ask({ prompt }) {
    prompt.out("The repository gets deploy-frontend.sh with examples. The first deployment stops there until you have filled it in.");
    return { fields: {}, secrets: {}, files: { "deploy-frontend.sh": FRONTEND_SCRIPT } };
  },
});

const external = frontend({ type: "external", label: "It is updated elsewhere", fields: {}, kind: "folder", live: false });

/** Every place the web app can go. A new one is a file here and an entry in this list. */
export const FRONTENDS: Frontend[] = [withBackend, sftp, ftps, pages, script, external] as Frontend[];
