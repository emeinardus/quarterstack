// SPDX-License-Identifier: AGPL-3.0-only
import type { Brand, UserId } from "./ids";

export type AreaId = Brand<string, "AreaId">;

/**
 * An area ("Bereich") groups projects, cloud accounts and review rules, e.g. one per client, club or side project.
 * Each area is white-labelled: everything shown inside it uses its own name, logo and colours.
 */
export interface Area {
  id: AreaId;
  ownerId: UserId;
  name: string;
  slug: string;
  branding: AreaBranding;
  createdAt: Date;
  updatedAt: Date;
}

export interface AreaBranding {
  /** Name shown instead of "Quarterdeck" inside this area (header, mails, reports). */
  displayName: string;
  /** Accent colour as #rrggbb. */
  accentColor: string;
  /** Key in the FileStore, or null for the generated monogram. */
  logoKey: string | null;
  /** Short monogram used when there is no logo, e.g. "ACME". */
  monogram: string;
}

const HEX = /^#[0-9a-f]{6}$/i;

export function isHexColor(value: string): boolean {
  return HEX.test(value);
}

/** Relative luminance per WCAG 2.2. */
export function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

export function contrastRatio(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Text colour for content on the accent colour: whichever of dark or light reads better. */
export function onAccentColor(accent: string): string {
  const dark = "#10201a";
  const light = "#ffffff";
  return contrastRatio(accent, dark) >= contrastRatio(accent, light) ? dark : light;
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function monogramFor(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 1 && words[0]!.length <= 4 && words[0] === words[0]!.toUpperCase()) return words[0]!;
  return words
    .slice(0, 3)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}
