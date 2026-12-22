// SPDX-License-Identifier: AGPL-3.0-only
import { DeployError, sha256, type Files } from "./release";
import { MANIFEST } from "./site";

/** A folder on somebody's web server. Paths are relative to the document root, with / between folders. */
export interface Webspace {
  /** Names in the document root or a folder below it; empty when there is no such folder. */
  list(folder?: string): Promise<string[]>;
  /** null when there is no such file. */
  read(path: string): Promise<Uint8Array | null>;
  /** Creates missing folders and replaces the file. */
  write(path: string, data: Uint8Array): Promise<void>;
  /** A file that is gone already is fine. */
  remove(path: string): Promise<void>;
  close(): Promise<void>;
}

interface Manifest {
  version: string;
  files: Record<string, string>;
  /** Files of the version before: kept once more for browsers that still show it. */
  previous?: string[];
}

/** What decides which version a browser gets comes last, so nobody sees an index.html whose files are not there yet. */
const LAST = ["config.json", "sw.js", "index.html"];
const order = (path: string) => (path.startsWith("assets/") ? 0 : LAST.indexOf(path) + 2);

/** Placeholders and settings files of the hosting company; not a website. */
const HARMLESS = /^(\.well-known|cgi-bin|error_docs|favicon\.ico|robots\.txt|\.ftpquota|\.user\.ini|\.DS_Store)$/i;

export interface UploadResult {
  uploaded: number;
  unchanged: number;
  removed: number;
}

export async function uploadSite(space: Webspace, site: Files, version: string, replace: boolean): Promise<UploadResult> {
  const known = await space.read(MANIFEST);
  let old: Manifest = { version: "", files: {} };
  if (known) {
    try {
      old = JSON.parse(new TextDecoder().decode(known)) as Manifest;
    } catch {
      /* Interrupted while writing: upload everything again. */
    }
  } else if (!replace) {
    const there = (await space.list()).filter((n) => !HARMLESS.test(n));
    if (there.length) {
      throw new DeployError(
        `The folder for the web app is not empty (${there.slice(0, 5).join(", ")}${there.length > 5 ? ", …" : ""}). Nothing was uploaded.\n` +
          "Point frontend.path to a folder of its own. If these files may be replaced, set replace: true below frontend; files with other names stay.",
      );
    }
  }

  const result: UploadResult = { uploaded: 0, unchanged: 0, removed: 0 };
  const files: Record<string, string> = {};
  for (const path of Object.keys(site).sort((a, b) => order(a) - order(b) || a.localeCompare(b))) {
    files[path] = sha256(site[path]!);
    if (old.files?.[path] === files[path]) result.unchanged++;
    else {
      await space.write(path, site[path]!);
      result.uploaded++;
    }
  }
  const left = Object.keys(old.files ?? {}).filter((p) => !(p in site));
  const before = (old.previous ?? []).filter((p) => !(p in site) && !left.includes(p));
  // Deploying the same version again must not take away the files of the one before.
  const again = left.length === 0;
  if (!again) {
    for (const path of before) {
      await space.remove(path);
      result.removed++;
    }
  }
  const manifest: Manifest = { version, files, previous: again ? before : left };
  await space.write(MANIFEST, new TextEncoder().encode(JSON.stringify(manifest, null, 1)));
  return result;
}
