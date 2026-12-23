// SPDX-License-Identifier: AGPL-3.0-only
// Builds the demo into dist/demo: the web app as it is, with recorded answers instead of a backend (demo/).
// Any web space can serve the folder, under an address of its own. Run after `pnpm build`.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { record } from "../demo/record.mjs";

const root = join(import.meta.dirname, "..");
const out = join(root, "dist/demo");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, "apps/web/dist"), out, { recursive: true, filter: (f) => !/\.map$|[\\/](sw\.js|config\.json)$/.test(f) });
cpSync(join(root, "demo/browser.js"), join(out, "demo.js"));
for (const lang of ["en", "de"]) writeFileSync(join(out, `demo-${lang}.json`), JSON.stringify(await record(lang)));

const page = readFileSync(join(out, "index.html"), "utf8");
const marked = page.replace("<title>Quarterstack</title>", '<title>Quarterstack demo</title>\n    <meta name="robots" content="noindex" />\n    <script src="/demo.js"></script>');
if (marked === page) throw new Error("index.html has no title to put the demo behind");
writeFileSync(join(out, "index.html"), marked);
writeFileSync(join(out, ".htaccess"), `# Every address of the app is index.html. Other web servers need the same rule.
<IfModule mod_rewrite.c>
  RewriteEngine On
  RewriteCond %{REQUEST_FILENAME} !-f
  RewriteRule ^ /index.html [L]
</IfModule>
<IfModule mod_headers.c>
  Header set X-Content-Type-Options "nosniff"
  Header set Cache-Control "no-cache"
  <FilesMatch "-[A-Za-z0-9_-]{8}\\.(js|css|woff2)$">
    Header set Cache-Control "public, max-age=31536000, immutable"
  </FilesMatch>
</IfModule>
`);
console.log("demo in dist/demo");
