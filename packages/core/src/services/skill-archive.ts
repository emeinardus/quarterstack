// SPDX-License-Identifier: AGPL-3.0-only
import { unzipSync, zipSync, type Zippable } from "fflate";
import type { SkillFile } from "../domain/skill";
import { DomainError, invalid } from "../errors";
import { isArchiveJunk, MAX_SKILL_BYTES, MAX_SKILL_FILE_BYTES, MAX_SKILL_FILES, SKILL_FILE } from "./skill-format";

/** Largest zip that is opened at all, in bytes. */
export const MAX_ZIP_BYTES = 12_582_912;

/**
 * Reads a zip into skill files. The folder may be at the top of the archive or inside one folder
 * (`my-skill/SKILL.md`), as Claude's own skill archives are. Sizes are checked from the archive's index
 * before anything is unpacked, and the unpacked sizes must match it. Nothing is ever written to disk.
 */
export function readSkillZip(data: Uint8Array): SkillFile[] {
  if (data.length > MAX_ZIP_BYTES) throw invalid("file", `the zip is larger than ${MAX_ZIP_BYTES / 1_048_576} MiB`);
  const declared = new Map<string, number>();
  let entries = 0;
  let total = 0;
  let unpacked: Record<string, Uint8Array>;
  try {
    unpacked = unzipSync(data, {
      filter(f) {
        if (f.name.endsWith("/")) return false; // folders carry no data
        if (++entries > MAX_SKILL_FILES * 3) throw invalid("file", "the zip has too many entries");
        if (isArchiveJunk(f.name)) return false;
        if (f.originalSize > MAX_SKILL_FILE_BYTES) throw invalid("file", `${f.name} is larger than ${MAX_SKILL_FILE_BYTES / 1_048_576} MiB`);
        total += f.originalSize;
        if (total > MAX_SKILL_BYTES) throw invalid("file", `the zip unpacks to more than ${MAX_SKILL_BYTES / 1_048_576} MiB`);
        declared.set(f.name, f.originalSize);
        return true;
      },
    });
  } catch (e) {
    if (e instanceof DomainError) throw e;
    throw invalid("file", "this is not a readable zip file");
  }
  let files = Object.entries(unpacked).map(([path, bytes]) => {
    if (bytes.length !== declared.get(path)) throw invalid("file", `${path}: the size in the zip does not match its content`);
    return { path, data: bytes };
  });
  // Archives made by Finder or "zip -r folder" hold the folder as the one top-level directory.
  if (!files.some((f) => f.path === SKILL_FILE)) {
    const tops = new Set(files.map((f) => f.path.split("/")[0]));
    if (tops.size === 1 && files.every((f) => f.path.includes("/"))) {
      const prefix = `${[...tops][0]}/`;
      files = files.map((f) => ({ path: f.path.slice(prefix.length), data: f.data }));
    }
  }
  return files;
}

/** A zip with the skill inside a folder named like the skill, the layout Claude's skill archives use. */
export function writeSkillZip(folder: string, files: SkillFile[], modified: Date): Uint8Array {
  const entries: Zippable = {};
  for (const f of [...files].sort((a, b) => a.path.localeCompare(b.path))) entries[`${folder}/${f.path}`] = [f.data, { mtime: modified, level: 6 }];
  return zipSync(entries);
}
