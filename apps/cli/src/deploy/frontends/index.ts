// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { t } from "../../setup/i18n";
import { frontend, type Frontend } from "../adapter";
import { runScript, workFolder, writeFiles } from "../script";
import { ftps, sftp } from "./webspace";

/** Served by the backend itself: one address, nothing else to host. Only for backends with `servesWebApp`. */
export const WITH_BACKEND = "backend";
const withBackend = frontend({
  type: WITH_BACKEND,
  label: () => t("Together with the backend", "Zusammen mit dem Backend"),
  hint: () => t("One place and one address for everything. The simplest way.", "Ein Ort und eine Adresse für alles. Am einfachsten."),
  fields: {},
  kind: "folder",
  live: true,
  ask: async () => ({ fields: {}, secrets: {}, summary: t("together with the backend", "zusammen mit dem Backend") }),
});

/** The workflow has extra steps for it, see repository-files.ts. */
const pages = frontend({
  type: "github-pages",
  label: () => "GitHub Pages",
  hint: () => t("Free, but only if your new repository is public or you have a paid GitHub plan.", "Kostenlos, aber nur, wenn dein neues Repository öffentlich ist oder du einen bezahlten GitHub-Plan hast."),
  fields: { path: z.string().min(1).default("site") },
  kind: "github-pages",
  live: false,
  deploy: async (site, { spec, out }) => {
    writeFiles(spec.path, site);
    out(`Web app: written to ${spec.path}/.`);
  },
  ask: async () => ({ fields: {}, secrets: {}, summary: "GitHub Pages" }),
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
  label: () => t("Somewhere else", "Woanders"),
  hint: () => t("Cloudflare, Netlify, a bucket and so on. You write the command for it into a prepared script.", "Cloudflare, Netlify, ein Bucket und so weiter. Den Befehl dafür trägst du in ein vorbereitetes Skript ein."),
  fields: { run: z.string().min(1).default("sh deploy-frontend.sh") },
  kind: "folder",
  live: true,
  async deploy(site, { spec, release, secrets }) {
    const dir = workFolder();
    writeFiles(dir, site);
    await runScript(spec.run, secrets, { QD_VERSION: release.version, QD_SITE: dir });
  },
  async ask({ iv }) {
    iv.info(t("Your repository gets deploy-frontend.sh with examples. The first deployment stops there until you have filled it in.", "Dein Repository bekommt deploy-frontend.sh mit Beispielen. Die erste Veröffentlichung hält dort an, bis du es ausgefüllt hast."));
    return { fields: {}, secrets: {}, files: { "deploy-frontend.sh": FRONTEND_SCRIPT }, summary: t("your script deploy-frontend.sh", "dein Skript deploy-frontend.sh") };
  },
});

const external = frontend({ type: "external", label: () => "external", hint: () => "", fields: {}, kind: "folder", live: false });

/** Every place the web app can go. A new one is a file here and an entry in this list. */
export const FRONTENDS: Frontend[] = [withBackend, sftp, ftps, pages, script, external] as Frontend[];
