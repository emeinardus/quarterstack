// SPDX-License-Identifier: AGPL-3.0-only

/** Branding of an area ("Bereich") as the API returns it. Nothing here is predefined; users create their own areas. */
export interface Branding {
  displayName: string;
  accentColor: string;
  monogram: string;
  logoUrl: string | null;
}

/** Neutral look used outside any area and before the user has created one. */
export const NEUTRAL: Branding = { displayName: "Quarterdeck", accentColor: "#9fc7b8", monogram: "q/", logoUrl: null };

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

/** Applies an area's branding to the whole interface through CSS variables, the title and the theme colour. */
export function applyBranding(b: Branding = NEUTRAL) {
  const root = document.documentElement.style;
  root.setProperty("--accent", b.accentColor);
  // Dark text on light accents, white text on dark accents.
  root.setProperty("--accent-ink", luminance(b.accentColor) > 0.18 ? "#10201a" : "#ffffff");
  document.title = b.displayName;
}
