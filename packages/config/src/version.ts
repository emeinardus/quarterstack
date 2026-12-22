// SPDX-License-Identifier: AGPL-3.0-only

/** Set by scripts/release-bundle.mjs: the version from the tag, or 0.1.0-edge.<commit> for a build of main. The image gets the same as QD_BUILD_VERSION. */
declare const __QD_VERSION__: string | undefined;

/** The version in the source code. A release tag has to match it. */
export const SOURCE_VERSION = "0.1.0";

export const VERSION: string = typeof __QD_VERSION__ === "string" ? __QD_VERSION__ : process.env.QD_BUILD_VERSION || SOURCE_VERSION;
