// SPDX-License-Identifier: AGPL-3.0-only

/** Set by scripts/release-bundle.mjs: the version from the tag, or 0.1.0-edge.<commit> for a build of main. The image gets the same as QS_BUILD_VERSION. */
declare const __QS_VERSION__: string | undefined;

/** The version in the source code. A release tag has to match it. */
export const SOURCE_VERSION = "0.1.0";

export const VERSION: string = typeof __QS_VERSION__ === "string" ? __QS_VERSION__ : process.env.QS_BUILD_VERSION || SOURCE_VERSION;
