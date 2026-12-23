// SPDX-License-Identifier: AGPL-3.0-only
import { DeployError, type Http } from "./release";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function get(http: Http, url: string): Promise<{ status: number; text: string; headers: Headers } | string> {
  try {
    const res = await http(url, { headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(35_000) });
    return { status: res.status, text: await res.text(), headers: res.headers };
  } catch (err) {
    const e = err as Error & { cause?: Error };
    return e.cause?.message ?? e.message;
  }
}

/** Waits until the backend answers in the new version and reaches its database. */
export async function checkBackend(http: Http, api: string, version: string, wait: (ms: number) => Promise<void> = sleep, tries = 12): Promise<void> {
  let last = "";
  for (let i = 0; i < tries; i++) {
    if (i) await wait(5_000);
    const r = await get(http, `${api}/v1/meta`);
    if (typeof r === "string") last = r;
    else if (r.status !== 200) last = `HTTP ${r.status}: ${r.text.slice(0, 300)}`;
    else {
      let meta: { version?: string; setupMode?: boolean; missing?: string[] };
      try {
        meta = JSON.parse(r.text);
      } catch {
        last = "the answer does not come from Quarterstack";
        continue;
      }
      if (meta.setupMode) last = `it is not fully configured${meta.missing?.length ? `; missing: ${meta.missing.join(", ")}` : ""}`;
      else if (meta.version !== version) last = `it still answers as version ${meta.version}`;
      else return;
    }
  }
  throw new DeployError(`The new backend does not work: ${last}\nThe web app was left as it is.`);
}

/** Looks at the web app the way a browser does. Returns what is wrong. */
export async function checkSite(http: Http, url: string, api: string, kind: "webspace" | "github-pages" | "folder" = "webspace"): Promise<string[]> {
  const config = await get(http, `${url}/config.json`);
  if (typeof config === "string") return [`${url} cannot be reached (${config}). Is the address set up and does it have a certificate?`];
  let given: string | undefined;
  try {
    given = (JSON.parse(config.text) as { apiUrl?: string }).apiUrl;
  } catch {
    /* handled below */
  }
  if (given !== api) return [`${url} does not show the files that were just uploaded. ${kind === "webspace" ? "Does the address point to the folder in frontend.path?" : "Does the address belong to the place they went to?"}`];
  const problems: string[] = [];
  const deep = await get(http, `${url}/tasks/some-page`);
  if (typeof deep !== "string" && !(deep.status === 200 && deep.text.includes("<div id=\"root\">"))) problems.push(`Reloading a page inside the app shows an error: ${kind === "webspace" ? "the web server does not use the uploaded .htaccess. It has" : "the web server has"} to answer unknown addresses with index.html.`);
  if (typeof deep !== "string" && !deep.headers.get("x-frame-options")) problems.push(kind === "webspace" ? "The web server does not send the security headers from the uploaded .htaccess (mod_headers)." : "The web server does not send the security headers; they are listed in the uploaded file _headers.");
  return problems;
}
