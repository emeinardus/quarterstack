// SPDX-License-Identifier: AGPL-3.0-only
import type { Files } from "./release";

/** The same rules the web image gives nginx (deploy/docker/web.*.conf). */
export const SECURITY_HEADERS: [string, string][] = [
  ["X-Content-Type-Options", "nosniff"],
  ["X-Frame-Options", "DENY"],
  ["Referrer-Policy", "no-referrer"],
  ["Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()"],
  ["Cross-Origin-Opener-Policy", "same-origin"],
];

/** Written next to the site: which files belong to Quarterstack. Nothing else is ever deleted. */
export const MANIFEST = ".quarterstack.json";

/** For Apache and LiteSpeed, which most shared web spaces run. */
export function htaccess(): string {
  return `# Written by Quarterstack. Changes are overwritten by the next deployment.
DirectoryIndex index.html

# Pages of the web app exist only in the browser: every address that is no file gets index.html.
<IfModule mod_rewrite.c>
  RewriteEngine On
  RewriteRule ^\\.well-known/ - [L]
  RewriteCond %{REQUEST_FILENAME} !-f
  RewriteRule ^ index.html [L]
</IfModule>

<IfModule mod_mime.c>
  AddType application/manifest+json .webmanifest
</IfModule>

<IfModule mod_headers.c>
${SECURITY_HEADERS.map(([k, v]) => `  Header always set ${k} "${v}"`).join("\n")}
  Header set Cache-Control "no-cache"
  <FilesMatch "^config\\.json$">
    Header set Cache-Control "no-store"
  </FilesMatch>
  # Files in assets/ carry a hash in their name and never change.
  <If "%{REQUEST_URI} =~ m#^/assets/#">
    Header set Cache-Control "public, max-age=31536000, immutable"
  </If>
</IfModule>

<Files "${MANIFEST}">
  <IfModule mod_authz_core.c>
    Require all denied
  </IfModule>
</Files>
`;
}

/** Understood by Cloudflare Pages, Netlify and others that take a folder of files. */
function headersFile(): string {
  const all = SECURITY_HEADERS.map(([k, v]) => `  ${k}: ${v}`).join("\n");
  return `/*\n${all}\n/config.json\n  Cache-Control: no-store\n/sw.js\n  Cache-Control: no-cache\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n`;
}

const bytes = (s: string) => new TextEncoder().encode(s);

/** The web bundle, told where its backend is, with the rules the place it goes to understands. */
export function buildSite(web: Files, api: string, kind: "webspace" | "github-pages" | "folder"): Files {
  const site: Files = { ...web, "config.json": bytes(`${JSON.stringify({ apiUrl: api })}\n`) };
  if (kind === "webspace") site[".htaccess"] = bytes(htaccess());
  if (kind === "folder") site["_headers"] = bytes(headersFile());
  // GitHub Pages has no fallback rule, but shows 404.html for unknown addresses.
  if (kind === "github-pages") site["404.html"] = web["index.html"]!;
  return site;
}
