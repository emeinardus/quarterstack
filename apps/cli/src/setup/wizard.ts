// SPDX-License-Identifier: AGPL-3.0-only
import { generateInstanceSecrets, generateVapidKeys, maskValue } from "@quarterdeck/config";
import { firstAccountCode } from "@quarterdeck/core";
import { DATABASES, TARGETS } from "./registry";
import { SetupAbort, type BackendTarget, type DatabaseOption, type SetupContext } from "./types";

const trimUrl = (u: string) => u.trim().replace(/\/+$/, "");
const origin = (u: string) => new URL(u).origin;

function requireUrl(value: string, what: string): string {
  try {
    const u = new URL(value);
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error();
    return trimUrl(value);
  } catch {
    throw new SetupAbort(`${what} must be an http(s) address, got "${value}".`);
  }
}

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
  const target = plugins.targets.find((t) => t.id === targetId)!;
  const prepared = await target.prepare(ctx);

  // 2. Database
  const dbs = plugins.databases.filter((d) => !target.serverless || d.serverlessCapable);
  const dbId = await prompt.choose("Where should the data live?", dbs.map((d) => ({ value: d.id, label: d.label })));
  const database = dbs.find((d) => d.id === dbId)!;
  const values: Record<string, string> = { DATABASE_URL: await database.collect(ctx, target) };

  // 3. Web app address
  const sameHost = target.servesWebApp && (await prompt.confirm("Does the backend also serve the web app (one address for both)?", !target.serverless));
  if (sameHost) {
    values.QD_PUBLIC_URL = requireUrl(await prompt.ask("Address of this instance", target.serverless ? undefined : "http://localhost:8080"), "The address");
    if (prepared.apiUrl && prepared.apiUrl !== `${values.QD_PUBLIC_URL}/api`) values.QD_API_URL = prepared.apiUrl;
  } else {
    prompt.out("The web app is hosted separately (deploy/docker/web.Dockerfile or any static host).");
    values.QD_PUBLIC_URL = requireUrl(await prompt.ask("Address of the web app (e.g. https://app.example.org)"), "The web app address");
    values.QD_API_URL = requireUrl(await prompt.ask("Address of the API", prepared.apiUrl), "The API address");
    values.CORS_ORIGINS = origin(values.QD_PUBLIC_URL);
    if (new URL(values.QD_API_URL).hostname.split(".").slice(-2).join(".") !== new URL(values.QD_PUBLIC_URL).hostname.split(".").slice(-2).join(".")) {
      prompt.out("Note: web app and API are on different domains. Some browsers block their cookies; a custom domain such as api.<your domain> avoids this.");
    }
  }
  const apiBase = values.QD_API_URL ?? `${values.QD_PUBLIC_URL}/api`;

  // 4. Sign-in
  const methods: string[] = [];
  if (await prompt.confirm("Sign-in with e-mail and password?", true)) methods.push("local");
  if (await prompt.confirm("Sign-in with an OpenID Connect provider (Keycloak, Authentik, Auth0, Entra, Google, Supabase Auth, ...)?", false)) {
    prompt.out(`Register a client there with the redirect URI ${apiBase}/v1/auth/oidc/callback`);
    values.OIDC_ISSUER = requireUrl(await prompt.ask("Issuer URL"), "The issuer");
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
    prompt.out("Get a token with: claude setup-token");
    values.CLAUDE_CODE_OAUTH_TOKEN = await prompt.secret("Token");
  }

  // 8. Secrets the instance creates for itself
  Object.assign(values, generateInstanceSecrets());
  if (!github) delete values.GITHUB_WEBHOOK_SECRET;

  // 9. Confirm and apply
  prompt.out("\nSummary (secrets masked):");
  prompt.out(`  backend   ${target.label}`);
  prompt.out(`  database  ${database.label}`);
  for (const [k, v] of Object.entries(values)) prompt.out(`  ${k.padEnd(22)} ${maskValue(k, v)}`);
  if (!(await prompt.confirm("\nApply this configuration?", true))) throw new SetupAbort("Nothing was changed.");
  const lines = await prepared.apply(values, ctx);
  for (const l of lines) prompt.out(l);
  prompt.out(`\nThe first account becomes admin and needs this Setup-Code: ${firstAccountCode(values.SESSION_SECRET!)}`);
  return { target, database, values, lines };
}
