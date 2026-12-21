// SPDX-License-Identifier: AGPL-3.0-only

/** Where GitHub lives. Defaults to github.com; a GitHub Enterprise Server sets both (GITHUB_URL, GITHUB_API_URL). */
export interface GitHubUrls {
  web: string;
  api: string;
}

export const GITHUB_COM: GitHubUrls = { web: "https://github.com", api: "https://api.github.com" };
