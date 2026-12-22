// SPDX-License-Identifier: AGPL-3.0-only
import { generateInstanceSecrets, generateVapidKeys, INSTANCE_KEYS, keepInstanceKeys, maskValue } from "@quarterdeck/config";
import { randomBytes } from "node:crypto";
import { firstAccountCode } from "@quarterdeck/core";
import { DATABASES, TARGETS } from "./registry";
import { SetupAbort, type BackendTarget, type DatabaseOption, type Prompt, type SetupContext } from "./types";

const trimUrl = (u: string) => u.trim().replace(/\/+$/, "");
const origin = (u: string) => new URL(u).origin;

/** Asks until the answer is an http(s) address, so one typo does not throw away everything entered before. */
async function askUrl(prompt: Prompt, question: string, def?: string, site = false): Promise<string> {
  for (;;) {
    const value = await prompt.ask(question, def);
    if (site && URL.canParse(value) && !(value.startsWith("https://") && new URL(value).pathname === "/")) {
      prompt.out("The web app needs an https address of its own, without a path, e.g. https://deck.example.org");
      continue;
    }
    if (/^https?:\/\//i.test(value) && URL.canParse(value)) return trimUrl(value);
    prompt.out(`"${value}" is not an address. It has to start with http:// or https://, e.g. https://quarterdeck.example.org`);
  }
}

/** Every route of the API is below /api: https://api.example.org means https://api.example.org/api. */
const withApiPath = (u: string) => (new URL(u).pathname === "/" ? `${u}/api` : u);

export interface WizardResult {
  target: BackendTarget;
  database: DatabaseOption;
  values: Record<string, string>;
  lines: string[];
}

/**
 * qd setup: asks where the backend runs, where the data lives, where the web app is, and how people
 * sign in. Nothing is preselected for a particular provider; every platform and database is a plugin
 * (see registry.ts).
 */
export async function runWizard(ctx: SetupContext, plugins = { targets: TARGETS, databases: DATABASES }): Promise<WizardResult> {
  const { prompt } = ctx;
  prompt.out("Quarterdeck setup. Secrets are generated for you. Nothing is sent anywhere before you confirm.\n");

  // 1. Backend
  const targetId = await prompt.choose("Where should the backend run?", plugins.targets.map((t) => ({ value: t.id, label: t.label })));
  const chosen = plugins.targets.find((t) => t.id === targetId)!;
  const prepared = await chosen.prepare(ctx);
  const target: BackendTarget = { ...chosen, ...prepared.target };

  // 2. Database
  const dbs = plugins.databases.filter((d) => !target.serverless || d.serverlessCapable);
  const dbId = await prompt.choose("Where should the data live?", dbs.map((d) => ({ value: d.id, label: d.label })));
  const database = dbs.find((d) => d.id === dbId)!;
  const values: Record<string, string> = { DATABASE_URL: await database.collect(prepared.dataFolder ? { ...ctx, envFile: `${prepared.dataFolder}/quarterdeck.env` } : ctx, target) };

  // 3. Web app address
  const sameHost = prepared.oneAddress ?? (target.servesWebApp && (await prompt.confirm("Does the backend also serve the web app (one address for both)?", !target.serverless)));
  if (sameHost) {
    values.QD_PUBLIC_URL = await askUrl(prompt, "Address of this instance", prepared.oneAddress ? undefined : target.serverless ? prepared.apiUrl?.replace(/\/api$/, "") : "http://localhost:8080", prepared.hostsWebApp);
  } else {
    if (!prepared.hostsWebApp) prompt.out("The web app is hosted separately (deploy/docker/web.Dockerfile or any static host).");
    values.QD_PUBLIC_URL = await askUrl(prompt, "Address of the web app (e.g. https://app.example.org)", undefined, prepared.hostsWebApp);
    values.QD_API_URL = withApiPath(await askUrl(prompt, "Address of the API (e.g. https://api.example.org/api)", prepared.suggestApiUrl?.(values.QD_PUBLIC_URL) ?? prepared.apiUrl));
    values.CORS_ORIGINS = origin(values.QD_PUBLIC_URL);
    if (new URL(values.QD_API_URL).hostname !== new URL(values.QD_PUBLIC_URL).hostname) {
      prompt.out("Note: put both under one domain of your own, such as app.<your domain> and api.<your domain>. Two names a platform hands out (under vercel.app, for example) count as different websites, and some browsers then block the sign-in cookies.");
    }
  }
  const apiBase = values.QD_API_URL ?? `${values.QD_PUBLIC_URL}/api`;

  // 4. Sign-in
  const methods: string[] = [];
  if (await prompt.confirm("Sign-in with e-mail and password?", true)) methods.push("local");
  if (await prompt.confirm("Sign-in with an OpenID Connect provider (Keycloak, Authentik, Auth0, Entra, Google, Supabase Auth, ...)?", false)) {
    prompt.out(`Register a client there with the redirect URI ${apiBase}/v1/auth/oidc/callback`);
    values.OIDC_ISSUER = await askUrl(prompt, "Issuer URL");
    values.OIDC_CLIENT_ID = await prompt.ask("Client ID");
    values.OIDC_CLIENT_SECRET = await prompt.secret("Client secret");
    const name = await prompt.ask("Button label", "Single Sign-On");
    if (name !== "Single Sign-On") values.OIDC_DISPLAY_NAME = name;
    methods.push("oidc");
  }
  const github = await prompt.confirm("Connect GitHub (repositories, and optionally sign-in with GitHub)?", false);
  if (github) {
    const asApp = await prompt.confirm("Use a GitHub App (read access per repository) instead of a classic OAuth app?", false);
    values.GITHUB_AUTH_MODE = asApp ? "app" : "oauth";
    if (asApp) {
      prompt.out("Create a GitHub App at https://github.com/settings/apps/new (permissions: see docs/en/github.md)");
    } else {
      prompt.out("Create an OAuth app at https://github.com/settings/applications/new");
    }
    prompt.out(`  Homepage URL: ${values.QD_PUBLIC_URL}`);
    prompt.out(`  Callback URL: ${apiBase}/v1/auth/github/callback`);
    if (asApp) {
      const slug = await prompt.ask("Short name of the app, from github.com/apps/<name> (empty: skip)", "");
      if (slug.trim()) values.GITHUB_APP_SLUG = slug.trim();
    }
    values.GITHUB_CLIENT_ID = await prompt.ask("GitHub client ID");
    values.GITHUB_CLIENT_SECRET = await prompt.secret("GitHub client secret");
    if (await prompt.confirm("Also allow sign-in with GitHub?", false)) {
      prompt.out(`  Add this callback URL to the GitHub app as well: ${apiBase}/v1/auth/github/callback`);
      methods.push("github");
    }
  }
  if (methods.length === 0) throw new SetupAbort("At least one sign-in method is needed.");
  values.AUTH_METHODS = methods.join(",");

  // 5. Push
  if (await prompt.confirm("Send push notifications to browsers (needs an https address; localhost works too)?", false)) {
    values.WEB_PUSH = "on";
    Object.assign(values, generateVapidKeys());
    const subject = await prompt.ask("Contact for the push services (mailto:you@example.org, empty: the public address)", "");
    if (subject.trim()) values.VAPID_SUBJECT = subject.trim();
  }

  // 6. E-mail
  const mail = await prompt.choose("How should e-mails be sent (password reset, digest, notifications)?", [
    { value: "log", label: "Not at all for now" },
    { value: "smtp", label: "Through an SMTP server" },
    { value: "postmark", label: "Postmark" },
    { value: "resend", label: "Resend" },
  ], "log");
  if (mail !== "log") {
    values.MAIL_DRIVER = mail;
    if (mail === "smtp") values.SMTP_URL = await prompt.secret("SMTP address, e.g. smtp://user:password@mail.example.org:587");
    else values.MAIL_API_KEY = await prompt.secret("API key of the mail service");
    values.MAIL_FROM = await prompt.ask("Sender", `Quarterdeck <quarterdeck@${new URL(values.QD_PUBLIC_URL!).hostname}>`);
  }

  // 7. Reviews with Claude need a server that keeps running.
  if (!target.serverless && (await prompt.confirm("Let Claude review pull requests with your own subscription?", false))) {
    values.REVIEW_RUNNER = await prompt.choose("Where should reviews run?", [
      { value: "docker", label: "Each in its own Docker container (recommended)" },
      { value: "local", label: "On this machine with the installed claude program" },
    ], "docker");
    if (values.REVIEW_RUNNER === "docker") prompt.out("The server needs access to Docker and the runner image. When Quarterdeck itself runs in a container, a few lines in compose.yaml and REVIEW_WORK_DIR are needed as well: see docs/en/reviews.md.");
    prompt.out("Get a token with: claude setup-token");
    values.CLAUDE_CODE_OAUTH_TOKEN = await prompt.secret("Token");
  }

  // 8. Secrets the instance creates for itself
  Object.assign(values, generateInstanceSecrets());
  if (!github) delete values.GITHUB_WEBHOOK_SECRET;
  if (!target.keepsRunning) Object.assign(values, { SCHEDULER: "off", CRON_SECRET: randomBytes(32).toString("base64url") });
  const known = prepared.existing ?? {};
  const kept = keepInstanceKeys(values, known, prepared.setElsewhere);
  if (INSTANCE_KEYS.some((k) => known[k] && kept[k] === known[k])) prompt.out("\nThis instance is set up already. Its own keys stay as they are, so stored tokens keep working.");

  // 9. Confirm and apply
  prompt.out("\nSummary (secrets masked):");
  prompt.out(`  backend   ${target.label}`);
  prompt.out(`  database  ${database.label}`);
  for (const [k, v] of Object.entries(kept)) prompt.out(`  ${k.padEnd(22)} ${maskValue(k, v)}`);
  if (!(await prompt.confirm("\nApply this configuration?", true))) throw new SetupAbort("Nothing was changed.");
  const lines = await prepared.apply(kept, ctx);
  for (const l of lines) prompt.out(l);
  if (kept.CRON_SECRET && !prepared.callsJobs) {
    prompt.out("\nThis platform runs nothing in the background. Let a cron service call these addresses every minute, with the header Authorization: Bearer <CRON_SECRET>:");
    for (const job of ["digest", "usage"]) prompt.out(`  ${apiBase}/v1/internal/${job}/run`);
    prompt.out(`  CRON_SECRET: ${kept.CRON_SECRET}`);
  }
  prompt.out(kept.SESSION_SECRET ? `\nThe first account becomes admin and needs this Setup-Code: ${firstAccountCode(kept.SESSION_SECRET)}` : "\nThe Setup-Code for the first account is the same as before; the log of the instance shows it.");
  return { target, database, values: kept, lines };
}
