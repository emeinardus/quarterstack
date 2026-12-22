// SPDX-License-Identifier: AGPL-3.0-only
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { generateInstanceSecrets, generateVapidKeys, INSTANCE_KEYS, keepInstanceKeys, parseEnvFile, updateEnvFile } from "@quarterdeck/config";
import { firstAccountCode } from "@quarterdeck/core";
import type { SshTools } from "../deploy/adapter";
import { BACKENDS } from "../deploy/backends";
import { FRONTENDS, WITH_BACKEND } from "../deploy/frontends";
import { DeployError, type Http } from "../deploy/release";
import { newerReleases } from "../deploy/update";
import { isForeign, siteOf, suggestApiAddress, toAddress } from "./address";
import { t } from "./i18n";
import { Interview, type TerminalIo } from "./interview";
import { DATABASES } from "./registry";
import { askRepository, latestRun, publish, redeploy, watchDeployment, type GhProgram, type RepositoryAnswer } from "./repository";
import { SetupAbort, type DatabaseAnswer, type Fetch } from "./types";

export interface WizardDeps {
  io: TerminalIo;
  fetch: Fetch;
  gh: GhProgram;
  ssh: SshTools;
  tryDatabase(url: string): Promise<string | null>;
  /** Where the first way writes its configuration. */
  envFile: string;
  /** Another repository to take Quarterdeck from (a fork). */
  source?: string;
  wait?: (ms: number) => Promise<void>;
}

export type Way = "here" | "online" | "file";

export interface WizardResult {
  way: Way;
  values: Record<string, string>;
}

interface Part {
  id: string;
  title: string;
  /** For the summary. */
  lines: string[];
}

interface Plan {
  way: Way;
  parts: Part[];
  /** Everything but DATABASE_URL and the instance's own keys. */
  values: Record<string, string>;
  database: DatabaseAnswer;
  online?: Omit<Parameters<typeof publish>[2], "values"> & { url: string };
  /** What happens after agreeing. */
  consequence: string;
}

const BLOCK = "─".repeat(64);

/**
 * qd setup. One question at a time, in the order people think: how, where, under which address, which data, who signs
 * in. Everything entered is tried out at once, nothing is changed before the summary is confirmed, and every answer
 * can be changed until then and after a failure.
 */
export async function runWizard(deps: WizardDeps): Promise<WizardResult> {
  const { io } = deps;
  const iv = new Interview(io);
  io.out(t("Setting up Quarterdeck", "Quarterdeck einrichten"));
  io.out(BLOCK);
  io.out(t("Enter takes the suggestion in [ ]. < goes one question back. Ctrl+C quits.\nNothing is created or changed before you agree at the end.", "Enter übernimmt den Vorschlag in [ ]. < geht eine Frage zurück. Strg+C beendet.\nEs wird nichts angelegt oder geändert, bevor du am Ende zustimmst."));

  for (;;) {
    const plan = await iv.run(() => ask(iv, deps));
    if (!(await confirmPlan(iv, plan))) continue;
    try {
      return await apply(iv, plan, deps);
    } catch (err) {
      if (!(err instanceof SetupAbort || err instanceof DeployError)) throw err;
      io.out(`\n✗ ${err.message}`);
      io.out(t("Your answers are kept. You can correct them or try again.", "Deine Eingaben bleiben erhalten. Du kannst sie ändern oder es noch einmal versuchen."));
    }
  }
}

/** Shows everything in one place. False: a part was opened again. */
async function confirmPlan(iv: Interview, plan: Plan): Promise<boolean> {
  const { io } = iv;
  io.out(`\n${BLOCK}\n${t("Summary", "Zusammenfassung")}\n`);
  const width = Math.max(...plan.parts.map((p) => p.title.length)) + 2;
  plan.parts.forEach((p, i) => p.lines.forEach((line, n) => io.out(n ? `     ${"".padEnd(width)}${line}` : `  ${i + 1}  ${p.title.padEnd(width)}${line}`)));
  io.out(`\n${plan.consequence}`);
  for (;;) {
    const a = (await io.line(t(`\nEnter: go ahead   1-${plan.parts.length}: change this part > `, `\nEnter: loslegen   1-${plan.parts.length}: diesen Teil ändern > `))).trim();
    if (!a) return true;
    const part = plan.parts[Number(a) - 1];
    if (part) {
      iv.reopen(part.id);
      return false;
    }
    io.out(t("Please press Enter or enter the number of a part.", "Bitte Enter drücken oder die Nummer eines Teils eingeben."));
  }
}

async function ask(iv: Interview, deps: WizardDeps): Promise<Plan> {
  iv.section("way", t("How should Quarterdeck run?", "Wie soll Quarterdeck laufen?"));
  const way = await iv.choose<Way>({
    id: "way",
    q: t("Please choose:", "Bitte wählen:"),
    options: [
      {
        value: "online",
        label: t("Online, set up for me", "Online, fertig eingerichtet"),
        hint: t("You choose where: a server of your own, Vercel, web space and so on. Quarterdeck puts everything there and brings updates.", "Du wählst, wo: eigener Server, Vercel, Webspace und so weiter. Quarterdeck bringt alles dorthin und holt Updates."),
      },
      {
        value: "here",
        label: t("On this computer or server, with Docker", "Auf diesem Rechner oder Server, mit Docker"),
        hint: t("Writes the configuration here. You start it with one command.", "Schreibt die Konfiguration hierher. Du startest es mit einem Befehl."),
      },
      {
        value: "file",
        label: t("Only a file with the settings", "Nur eine Datei mit den Einstellungen"),
        hint: t("For people who put everything online by themselves. Nothing is deployed.", "Für Leute, die alles selbst online bringen. Es wird nichts veröffentlicht."),
      },
    ],
  });
  return way === "online" ? askOnline(iv, deps) : askManual(iv, deps, way);
}

const step = (n: number, of: number, title: string) => t(`Step ${n} of ${of}: ${title}`, `Schritt ${n} von ${of}: ${title}`);

async function askOnline(iv: Interview, deps: WizardDeps): Promise<Plan> {
  const { fetch, ssh } = deps;

  iv.section("github", step(1, 5, "GitHub"), t("A repository of yours deploys Quarterdeck and proposes new versions.", "Ein Repository von dir veröffentlicht Quarterdeck und schlägt neue Versionen vor."));
  const answer = await askRepository(iv, fetch, deps.gh, deps.source);
  const version = await iv.once("version", answer.source, async () => (await newerReleases(fetch as unknown as Http, answer.source, "0.0.0", answer.readToken))[0]?.version ?? "edge");

  iv.section("backend", step(2, 5, t("Backend", "Backend")), t("The part that works: data, sign-in, GitHub, digest.", "Der Teil, der arbeitet: Daten, Anmeldung, GitHub, Tagesüberblick."));
  const backends = BACKENDS.filter((b) => b.ask);
  const backendType = await iv.choose({ id: "backend.place", q: t("Where should the backend run?", "Wo soll das Backend laufen?"), options: backends.map((b) => ({ value: b.type, label: b.label(), hint: b.hint() })) });
  const backend = backends.find((b) => b.type === backendType)!;
  const b = await backend.ask!({ iv, fetch, ssh, url: "" });
  if (backend.type === "server" && answer.readToken) {
    b.secrets.REGISTRY_TOKEN = await iv.secret({
      id: "server.image",
      help: t("Quarterdeck is private, so the server needs a token for the program image as well (the right is preselected):", "Quarterdeck ist privat, deshalb braucht auch der Server ein Token für das Programm-Image (das Recht ist vorausgewählt):") + "\nhttps://github.com/settings/tokens/new?scopes=read:packages&description=Quarterdeck%20image",
      q: t("Token for the image", "Token für das Image"),
    });
  }

  iv.section("web", step(3, 5, t("Web app", "Web-App")), t("The part you see in the browser.", "Der Teil, den du im Browser siehst."));
  const frontends = FRONTENDS.filter((f) => f.ask && (f.type !== WITH_BACKEND || backend.servesWebApp));
  let isPublic = false;
  let frontendType: string;
  for (;;) {
    frontendType = await iv.choose({ id: "web.place", q: t("Where should the web app be?", "Wo soll die Web-App liegen?"), options: frontends.map((f) => ({ value: f.type, label: f.label(), hint: f.hint() })) });
    if (frontendType !== "github-pages") break;
    const how = await iv.choose({
      id: "web.pages",
      q: t("GitHub Pages works only under one of these conditions:", "GitHub Pages geht nur unter einer dieser Bedingungen:"),
      options: [
        { value: "public", label: t("My new repository may be public", "Mein neues Repository darf öffentlich sein"), hint: t("It shows addresses and settings, never passwords.", "Es zeigt Adressen und Einstellungen, nie Passwörter.") },
        { value: "paid", label: t("I have a paid GitHub plan", "Ich habe einen bezahlten GitHub-Plan") },
        { value: "other", label: t("Neither, choose another place", "Beides nicht, anderen Ort wählen") },
      ],
    });
    isPublic = how === "public";
    if (how !== "other") break;
    iv.forget("web.place", "web.pages");
  }
  const frontend = frontends.find((f) => f.type === frontendType)!;
  const together = frontend.type === WITH_BACKEND;
  const vercelName = together && backend.type === "vercel";
  const url = await iv.ask({
    id: "web.url",
    help: t("A name below a domain that belongs to you, for example deck.example.org.", "Ein Name unter einer Domain, die dir gehört, zum Beispiel deck.example.org.") + (vercelName ? t("\nWithout a domain: any free name below vercel.app, for example my-deck.vercel.app.", "\nOhne eigene Domain: ein freier Name unter vercel.app, zum Beispiel mein-deck.vercel.app.") : ""),
    q: t("Under which address do you want to open Quarterdeck?", "Unter welcher Adresse willst du Quarterdeck öffnen?"),
    clean: toAddress,
    check: (v) => checkSite(v, vercelName),
  });
  const web = new URL(url).hostname;
  let api = url;
  if (!together) {
    api = await iv.ask({
      id: "web.api",
      help: t(
        `The backend gets an address of its own. It has to end in ${siteOf(web)} as well: only then does the browser treat both as one website and keep you signed in.\nThe name does not have to exist yet; you create it after the first deployment.`,
        `Das Backend bekommt eine eigene Adresse. Sie muss auch auf ${siteOf(web)} enden: Nur dann behandelt der Browser beide als eine Website, und du bleibst angemeldet.\nDen Namen muss es noch nicht geben; du legst ihn nach der ersten Veröffentlichung an.`,
      ),
      q: t("Address of the backend", "Adresse des Backends"),
      def: suggestApiAddress(url),
      clean: (v) => toAddress(v).replace(/\/api$/, ""),
      check: (v) => {
        const wrong = checkSite(v, false);
        if (wrong) return wrong;
        const host = new URL(v).hostname;
        if (host === web) return t("This is the address of the web app. The backend needs another one.", "Das ist die Adresse der Web-App. Das Backend braucht eine andere.");
        return siteOf(host) === siteOf(web) ? null : t(`It has to end in ${siteOf(web)}, otherwise the sign-in does not work.`, `Sie muss auf ${siteOf(web)} enden, sonst funktioniert die Anmeldung nicht.`);
      },
    });
  }
  const f = await frontend.ask!({ iv, fetch, ssh, url });

  iv.section("database", step(4, 5, t("Database", "Datenbank")), t("Where your tasks, notes and settings are stored.", "Dort werden deine Aufgaben, Notizen und Einstellungen gespeichert."));
  const keepsRunning = backend.keepsRunning(b.fields as never) !== false;
  const database = await askDatabase(iv, deps, backend.hasDisk ? "/data" : null, true, !keepsRunning);

  iv.section("signin", step(5, 5, t("Sign-in", "Anmeldung")));
  const signin = await askSignIn(iv, url, `${api}/api`, { reviews: !!backend.hasDisk });

  return {
    way: "online",
    values: { ...signin.values, QD_PUBLIC_URL: url, ...(!together && { QD_API_URL: `${api}/api` }), ...(!keepsRunning && { CRON_SECRET: "" }) },
    database,
    parts: [
      { id: "github", title: "GitHub", lines: [`${answer.repo} (${answer.exists ? t("exists", "gibt es schon") : isPublic ? t("new, public", "neu, öffentlich") : t("new, private", "neu, privat")})`] },
      { id: "backend", title: "Backend", lines: [b.summary, ...(together ? [] : [api])] },
      { id: "web", title: t("Web app", "Web-App"), lines: [f.summary, url] },
      { id: "database", title: t("Database", "Datenbank"), lines: [database.summary] },
      { id: "signin", title: t("Sign-in", "Anmeldung"), lines: signin.summary },
    ],
    online: {
      answer,
      version,
      isPublic,
      url,
      frontend: { type: f.type ?? frontend.type, url, ...f.fields },
      backend: { type: backend.type, url: api, ...b.fields },
      secrets: { ...b.secrets, ...f.secrets },
      files: { ...b.files, ...f.files },
    },
    consequence: t("When you agree, the repository is created and deploys Quarterdeck. This takes about three minutes.", "Wenn du zustimmst, wird das Repository angelegt, und es veröffentlicht Quarterdeck. Das dauert etwa drei Minuten."),
  };
}

function checkSite(v: string, vercelName: boolean): string | null {
  if (!URL.canParse(v) || !new URL(v).hostname.includes(".")) return t("That is no complete address. Example: deck.example.org", "Das ist keine vollständige Adresse. Beispiel: deck.example.org");
  const u = new URL(v);
  if (u.protocol !== "https:") return t("The address has to start with https://", "Die Adresse muss mit https:// beginnen.");
  if (u.pathname !== "/" || u.search) return t(`Quarterdeck needs an address of its own, without anything behind ${u.hostname}.`, `Quarterdeck braucht eine eigene Adresse, ohne etwas hinter ${u.hostname}.`);
  if (isForeign(u.hostname) && !(vercelName && u.hostname.endsWith(".vercel.app"))) {
    return t(`${u.hostname} belongs to the hosting company, so you cannot create names there. Please take a name below your own domain.`, `${u.hostname} gehört dem Anbieter, dort kannst du keine eigenen Namen anlegen. Bitte nimm einen Namen unter deiner eigenen Domain.`);
  }
  return null;
}

async function askManual(iv: Interview, deps: WizardDeps, way: "here" | "file"): Promise<Plan> {
  iv.section("address", step(1, 3, t("Address", "Adresse")));
  const check = (v: string) => (URL.canParse(v) && /^https?:$/.test(new URL(v).protocol) ? null : t("That is no address. Example: https://deck.example.org", "Das ist keine Adresse. Beispiel: https://deck.example.org"));
  const url = await iv.ask({
    id: "url",
    help: way === "here" ? t("For trying it out on this computer, the suggestion is right. For others to reach it, enter the address it gets.", "Zum Ausprobieren auf diesem Rechner passt der Vorschlag. Sollen andere es erreichen, gib die Adresse ein, die es bekommt.") : undefined,
    q: t("Under which address do you want to open Quarterdeck?", "Unter welcher Adresse willst du Quarterdeck öffnen?"),
    ...(way === "here" && { def: "http://localhost:8080" }),
    clean: toAddress,
    check,
  });
  let api = url;
  let functions = false;
  if (way === "file") {
    if (await iv.confirm({ id: "split", help: t("The container shows the web app and answers the API under one address.", "Der Container zeigt die Web-App und beantwortet die API unter einer Adresse."), q: t("Do you want to host the web app separately?", "Willst du die Web-App getrennt hosten?"), def: false })) {
      api = await iv.ask({ id: "api", q: t("Address of the backend", "Adresse des Backends"), def: suggestApiAddress(url), clean: (v) => toAddress(v).replace(/\/api$/, ""), check });
    }
    functions = await iv.confirm({ id: "functions", q: t("Does the backend run as a function that sleeps between requests (AWS Lambda, Azure Functions, ...)?", "Läuft das Backend als Funktion, die zwischen den Anfragen schläft (AWS Lambda, Azure Functions, ...)?"), def: false });
  }

  iv.section("database", step(2, 3, t("Database", "Datenbank")));
  const folder = way === "here" ? dirname(resolve(deps.envFile)) : functions ? null : "/data";
  const database = await askDatabase(iv, deps, folder, way === "file", functions);

  iv.section("signin", step(3, 3, t("Sign-in", "Anmeldung")));
  const signin = await askSignIn(iv, url, `${api}/api`, { reviews: !functions });
  const file = way === "here" ? deps.envFile : platformFile(deps.envFile);
  return {
    way,
    values: { ...signin.values, QD_PUBLIC_URL: url, ...(api !== url && { QD_API_URL: `${api}/api`, CORS_ORIGINS: new URL(url).origin }), ...(functions && { SCHEDULER: "off", CRON_SECRET: "" }) },
    database,
    parts: [
      { id: "address", title: t("Address", "Adresse"), lines: [url, ...(api !== url ? [api] : [])] },
      { id: "database", title: t("Database", "Datenbank"), lines: [database.summary] },
      { id: "signin", title: t("Sign-in", "Anmeldung"), lines: signin.summary },
    ],
    consequence: t(`When you agree, ${file} is written.`, `Wenn du zustimmst, wird ${file} geschrieben.`),
  };
}

const platformFile = (envFile: string) => join(dirname(envFile), "quarterdeck.platform.env");

async function askDatabase(iv: Interview, deps: WizardDeps, dataFolder: string | null, fixedFolder: boolean, serverless: boolean): Promise<DatabaseAnswer> {
  const options = DATABASES.filter((d) => dataFolder || !d.needsDisk);
  const id = await iv.choose({ id: "db.place", q: t("Where should the data be stored?", "Wo sollen die Daten gespeichert werden?"), options: options.map((d) => ({ value: d.id, label: d.label(), hint: d.hint() })) });
  return options.find((d) => d.id === id)!.ask({ iv, fetch: deps.fetch, dataFolder, fixedFolder, serverless, tryDatabase: deps.tryDatabase });
}

async function askSignIn(iv: Interview, url: string, api: string, { reviews }: { reviews: boolean }): Promise<{ values: Record<string, string>; summary: string[] }> {
  const values: Record<string, string> = {};
  const methods = ["local"];
  const names = [t("e-mail and password", "E-Mail und Passwort")];
  const summary: string[] = [];
  iv.info(t("You sign in with e-mail and password. You create your account after the setup.", "Du meldest dich mit E-Mail und Passwort an. Deinen Account legst du nach der Einrichtung an."));
  const callback = `${api}/v1/auth/github/callback`;
  const github = await iv.choose({
    id: "si.github",
    help: t("Quarterdeck shows your repositories, pull requests and releases once GitHub is connected.", "Mit verbundenem GitHub zeigt Quarterdeck deine Repositories, Pull Requests und Releases."),
    q: t("Connect GitHub now?", "GitHub jetzt verbinden?"),
    options: [
      { value: "later", label: t("Later", "Später"), hint: t("Quarterdeck works without it too. Run qd setup again for it.", "Quarterdeck läuft auch ohne. Starte dafür qd setup noch einmal.") },
      { value: "oauth", label: t("Yes, for all my repositories", "Ja, für alle meine Repositories"), hint: t("With an OAuth app at GitHub, created in a minute.", "Mit einer OAuth-App bei GitHub, in einer Minute angelegt.") },
      { value: "app", label: t("Yes, only for repositories I select", "Ja, nur für ausgewählte Repositories"), hint: t("With a GitHub App. Some more settings.", "Mit einer GitHub-App. Etwas mehr einzustellen.") },
    ],
    def: "later",
  });
  if (github !== "later") {
    values.GITHUB_AUTH_MODE = github;
    values.GITHUB_CLIENT_ID = await iv.ask({
      id: `si.${github}.id`,
      help:
        (github === "app" ? t("Create the GitHub App here (its permissions: docs/en/github.md):", "Lege die GitHub-App hier an (ihre Rechte: docs/de/github.md):") + " https://github.com/settings/apps/new" : t("Create the OAuth app here:", "Lege die OAuth-App hier an:") + " https://github.com/settings/applications/new") +
        `\n  Application name: Quarterdeck\n  Homepage URL:     ${url}\n  Callback URL:     ${callback}\n` +
        t("GitHub then shows a client ID, and \"Generate a new client secret\" shows a secret.", "GitHub zeigt dann eine Client ID, und „Generate a new client secret“ zeigt ein Secret."),
      q: "Client ID",
      check: (v) => (/^[A-Za-z0-9._-]{8,}$/.test(v) ? null : t("That does not look like a client ID, for example Ov23li…", "Das sieht nicht nach einer Client ID aus, zum Beispiel Ov23li…")),
    });
    values.GITHUB_CLIENT_SECRET = await iv.secret({ id: `si.${github}.secret`, q: "Client secret" });
    if (github === "app") {
      const slug = await iv.ask({ id: "si.app.slug", q: t("Short name of the app, from github.com/apps/<name> (empty: skip)", "Kurzname der App, aus github.com/apps/<name> (leer: überspringen)"), optional: true });
      if (slug) values.GITHUB_APP_SLUG = slug;
    }
    if (await iv.confirm({ id: "si.github.login", q: t("Do you also want to sign in with GitHub?", "Willst du dich auch mit GitHub anmelden können?"), def: true })) {
      methods.push("github");
      names.push("GitHub");
    }
  }

  if (await iv.confirm({ id: "si.more", help: t("There is more, all of it optional: e-mails, push notifications, single sign-on", "Es gibt noch mehr, alles freiwillig: E-Mails, Push-Nachrichten, Single Sign-On") + (reviews ? t(", reviews by Claude.", ", Reviews durch Claude.") : "."), q: t("Set up some of it now?", "Etwas davon jetzt einrichten?"), def: false })) {
    const mail = await iv.choose({
      id: "si.mail",
      q: t("Send e-mails (forgotten password, daily digest)?", "E-Mails verschicken (Passwort vergessen, Tagesüberblick)?"),
      options: [
        { value: "log", label: t("No", "Nein") },
        { value: "smtp", label: t("Through a mail server (SMTP)", "Über einen Mailserver (SMTP)") },
        { value: "postmark", label: "Postmark" },
        { value: "resend", label: "Resend" },
      ],
      def: "log",
    });
    if (mail !== "log") {
      values.MAIL_DRIVER = mail;
      if (mail === "smtp") values.SMTP_URL = await iv.secret({ id: "si.smtp", q: t("Address: smtp://user:password@mail.example.org:587", "Adresse: smtp://benutzer:passwort@mail.example.org:587"), check: (v) => (/^smtps?:\/\//.test(v) && URL.canParse(v) ? null : t("It starts with smtp:// or smtps://", "Sie beginnt mit smtp:// oder smtps://")) });
      else values.MAIL_API_KEY = await iv.secret({ id: `si.${mail}`, q: `API-Key (${mail === "postmark" ? "Postmark" : "Resend"})` });
      values.MAIL_FROM = await iv.ask({ id: "si.from", q: t("Sender", "Absender"), def: `Quarterdeck <quarterdeck@${siteOf(new URL(url).hostname)}>` });
      summary.push(t(`e-mails through ${mail}`, `E-Mails über ${mail}`));
    }
    if (await iv.confirm({ id: "si.push", q: t("Push notifications in the browser and on the phone?", "Push-Nachrichten im Browser und auf dem Handy?"), def: false })) {
      Object.assign(values, { WEB_PUSH: "on" }, await iv.once("vapid", "one", generateVapidKeys));
      const contact = await iv.ask({ id: "si.contact", q: t("E-mail address for the push services (empty: the address of Quarterdeck)", "E-Mail-Adresse für die Push-Dienste (leer: die Adresse von Quarterdeck)"), optional: true, check: (v) => (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.replace(/^mailto:/, "")) ? null : t("That is no e-mail address.", "Das ist keine E-Mail-Adresse.")) });
      if (contact) values.VAPID_SUBJECT = `mailto:${contact.replace(/^mailto:/, "")}`;
      summary.push(t("push notifications", "Push-Nachrichten"));
    }
    if (await iv.confirm({ id: "si.oidc", q: t("Single sign-on with a service of your own (Keycloak, Authentik, Entra, Google, ...)?", "Single Sign-On mit einem eigenen Dienst (Keycloak, Authentik, Entra, Google, ...)?"), def: false })) {
      values.OIDC_ISSUER = await iv.ask({ id: "si.issuer", help: t("Register Quarterdeck there with this redirect address:", "Trage Quarterdeck dort mit dieser Redirect-Adresse ein:") + `\n  ${api}/v1/auth/oidc/callback`, q: "Issuer URL", clean: toAddress, check: (v) => (URL.canParse(v) ? null : t("That is no address.", "Das ist keine Adresse.")) });
      values.OIDC_CLIENT_ID = await iv.ask({ id: "si.oidcid", q: "Client ID" });
      values.OIDC_CLIENT_SECRET = await iv.secret({ id: "si.oidcsecret", q: "Client secret" });
      const label = await iv.ask({ id: "si.oidcname", q: t("Text on the button", "Text auf dem Knopf"), def: "Single Sign-On" });
      if (label !== "Single Sign-On") values.OIDC_DISPLAY_NAME = label;
      methods.push("oidc");
      names.push(label);
    }
    if (reviews && (await iv.confirm({ id: "si.reviews", help: t("Claude then runs on the server with your own subscription. For that, Quarterdeck gets access to Docker, which means full control over the server.", "Claude läuft dann mit deinem eigenen Abo auf dem Server. Dafür bekommt Quarterdeck Zugriff auf Docker und damit die volle Kontrolle über den Server."), q: t("Let Claude review pull requests?", "Pull Requests von Claude prüfen lassen?"), def: false }))) {
      values.REVIEW_RUNNER = "docker";
      values.CLAUDE_CODE_OAUTH_TOKEN = await iv.secret({ id: "si.claude", help: t("Get the token with: claude setup-token", "Das Token bekommst du mit: claude setup-token"), q: t("Token of Claude", "Token von Claude") });
      summary.push(t("reviews by Claude", "Reviews durch Claude"));
    }
  }
  values.AUTH_METHODS = methods.join(",");
  return { values, summary: [names.join(", "), ...(github !== "later" ? [t("GitHub connected", "GitHub verbunden")] : []), ...summary] };
}

/** The keys an instance makes for itself. Made once, so trying again after a failure does not change them. */
async function withKeys(iv: Interview, values: Record<string, string>): Promise<Record<string, string>> {
  const made = await iv.once("instancekeys", "one", (): Record<string, string> => ({ ...generateInstanceSecrets(), CRON_SECRET: randomBytes(32).toString("base64url") }));
  const out: Record<string, string> = { ...values, SESSION_SECRET: made.SESSION_SECRET!, ENCRYPTION_KEY: made.ENCRYPTION_KEY! };
  if (values.GITHUB_CLIENT_ID) out.GITHUB_WEBHOOK_SECRET = made.GITHUB_WEBHOOK_SECRET!;
  if ("CRON_SECRET" in values) out.CRON_SECRET = made.CRON_SECRET!;
  return out;
}

async function apply(iv: Interview, plan: Plan, deps: WizardDeps): Promise<WizardResult> {
  const { io } = iv;
  io.out("");
  const values = await withKeys(iv, { ...plan.values, DATABASE_URL: await plan.database.url() });
  if (plan.way !== "online") return applyFile(iv, plan, values, deps);
  await applyOnline(iv, plan.online!, values, deps);
  return { way: plan.way, values };
}

function applyFile(iv: Interview, plan: Plan, values: Record<string, string>, { envFile }: WizardDeps): WizardResult {
  const { io } = iv;
  const file = plan.way === "here" ? envFile : platformFile(envFile);
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  const known = before ? parseEnvFile(before) : {};
  const elsewhere = Object.keys(known).filter((k) => k.endsWith("_FILE") && known[k]).map((k) => k.slice(0, -5));
  const kept = keepInstanceKeys(values, known, elsewhere);
  if (INSTANCE_KEYS.some((k) => known[k] && kept[k] === known[k])) io.out(t("An instance is set up here already. Its own keys stay as they are, so its data stays readable.", "Hier ist schon eine Instanz eingerichtet. Ihre Schlüssel bleiben, wie sie sind, damit ihre Daten lesbar bleiben."));
  if (plan.way === "here") {
    if (before) copyFileSync(file, `${file}.bak`);
    writeFileSync(file, updateEnvFile(before ?? "# Quarterdeck configuration, written by qd setup\n", kept), { mode: 0o600 });
    io.out(t(`✓ Wrote ${file}.${before ? ` The file before is ${file}.bak.` : ""}`, `✓ ${file} geschrieben.${before ? ` Die Datei davor ist ${file}.bak.` : ""}`));
    io.out(t("Start it with: docker compose up -d   (it runs already? docker compose restart quarterdeck)", "Starte es mit: docker compose up -d   (läuft es schon? docker compose restart quarterdeck)"));
  } else {
    writeFileSync(file, updateEnvFile("# Import these variables into your platform, then delete this file.\n", kept), { mode: 0o600 });
    io.out(t(`✓ Wrote ${file}. It contains passwords: import it into the environment variables of your platform, then delete it.`, `✓ ${file} geschrieben. Sie enthält Passwörter: Übernimm sie in die Umgebungsvariablen deiner Plattform und lösche sie danach.`));
    io.out(t("Container: ghcr.io, image quarterdeck, port 8080. Functions: quarterdeck-serverless.zip of a release. More: docs/en/deployment.md", "Container: ghcr.io, Image quarterdeck, Port 8080. Funktionen: quarterdeck-serverless.zip eines Release. Mehr: docs/de/deployment.md"));
    if (kept.SCHEDULER === "off") {
      const api = kept.QD_API_URL ?? `${kept.QD_PUBLIC_URL}/api`;
      io.out(t("Let a cron service call these addresses every minute, with the header Authorization: Bearer <CRON_SECRET from the file>:", "Lass einen Cron-Dienst diese Adressen jede Minute aufrufen, mit dem Header Authorization: Bearer <CRON_SECRET aus der Datei>:"));
      for (const job of ["digest", "usage"]) io.out(`  ${api}/v1/internal/${job}/run`);
    }
  }
  io.out(kept.SESSION_SECRET ? t(`\nYou need this code once, for your account: ${firstAccountCode(kept.SESSION_SECRET)}`, `\nDiesen Code brauchst du einmal, für deinen Account: ${firstAccountCode(kept.SESSION_SECRET)}`) : t("\nThe log of the instance shows the code for the first account.", "\nDen Code für den ersten Account zeigt das Log der Instanz."));
  return { way: plan.way, values: kept };
}

async function applyOnline(iv: Interview, online: NonNullable<Plan["online"]>, values: Record<string, string>, deps: WizardDeps): Promise<void> {
  const { io } = iv;
  const { fetch, wait } = deps;
  const { answer, url } = online;
  let last = await latestRun(fetch, answer);
  await publish(iv, fetch, { ...online, values });
  if (!answer.keepKeys) saveKeys(io, answer, url, values);

  for (;;) {
    io.out(t("\nDeploying. This takes about three minutes ...", "\nWird veröffentlicht. Das dauert etwa drei Minuten ..."));
    let ticks = 0;
    const run = await watchDeployment(fetch, answer, last, () => ++ticks % 12 === 0 && io.out(t(`  ... ${ticks / 12} min`, `  ... ${ticks / 12} min`)), wait);
    if (!run) {
      io.out(t(`It is still running or has not started: https://github.com/${answer.repo}/actions`, `Es läuft noch oder hat nicht begonnen: https://github.com/${answer.repo}/actions`));
      return;
    }
    last = await latestRun(fetch, answer);
    if (!run.ok) {
      io.out(t("\n✗ The deployment failed:", "\n✗ Die Veröffentlichung ist fehlgeschlagen:"));
      for (const e of run.errors) io.out(e.replace(/^/gm, "  "));
      io.out(`  ${run.url}`);
      if ((await io.line(t("\nEnter: try again   2: change my answers > ", "\nEnter: noch einmal versuchen   2: meine Angaben ändern > "))).trim() === "2") throw new SetupAbort(t("Choose what you want to change.", "Wähle, was du ändern willst."));
      await redeploy(fetch, answer);
      continue;
    }
    if (!run.todo.length) break;
    io.out(t("\n✓ Deployed. This is left for you to do:", "\n✓ Veröffentlicht. Das bleibt für dich zu tun:"));
    for (const todo of run.todo) io.out(explain(todo).replace(/^/gm, "  "));
    if ((await io.line(t("\nEnter: done, check again   2: later > ", "\nEnter: erledigt, noch einmal prüfen   2: später > "))).trim() === "2") {
      io.out(t(`To check again later: https://github.com/${answer.repo}/actions, Deploy, "Run workflow".`, `Später noch einmal prüfen: https://github.com/${answer.repo}/actions, Deploy, „Run workflow“.`));
      break;
    }
    await redeploy(fetch, answer);
  }
  io.out(`\n${BLOCK}\n${t(`Open ${url} and create your account.`, `Öffne ${url} und lege deinen Account an.`)}`);
  if (!answer.keepKeys) io.out(t(`You need the setup code from ${keysFile(answer)} for it.`, `Dafür brauchst du den Setup-Code aus ${keysFile(answer)}.`));
}

/** The deployment reports in English; the one thing nearly everybody has to do is said in both languages. */
function explain(todo: string): string {
  const dns = /^Create this DNS record .*?: (\S+)\s+(\S+)\s+→\s+(\S+)$/.exec(todo);
  if (!dns) return `- ${todo}`;
  const [, type, name, value] = dns as unknown as [string, string, string, string];
  const short = name.slice(0, -siteOf(name).length - 1) || "@";
  return t(
    `- Create a DNS record where you manage ${siteOf(name)}:\n    Type:   ${type}\n    Name:   ${short}\n    Target: ${value}\n  It often takes a few minutes until it works.`,
    `- Lege einen DNS-Eintrag an, dort wo du ${siteOf(name)} verwaltest:\n    Typ:  ${type}\n    Name: ${short}\n    Ziel: ${value}\n  Bis er wirkt, dauert es oft ein paar Minuten.`,
  );
}

const keysFile = ({ repo }: RepositoryAnswer) => `${repo.split("/")[1]}-keys.txt`;

/** In a file instead of on the screen: people send each other what a terminal shows. */
function saveKeys(io: TerminalIo, answer: RepositoryAnswer, url: string, values: Record<string, string>) {
  const file = resolve(keysFile(answer));
  writeFileSync(
    file,
    [
      `Quarterdeck, ${url}`,
      "",
      t("Setup code, needed once for the first account:", "Setup-Code, einmal nötig für den ersten Account:"),
      firstAccountCode(values.SESSION_SECRET!),
      "",
      t("Encryption key. Without it, the stored tokens in a backup of the database are unreadable:", "Schlüssel. Ohne ihn sind die gespeicherten Tokens in einer Sicherung der Datenbank nicht lesbar:"),
      values.ENCRYPTION_KEY!,
      "",
      t("Put both into your password manager, then delete this file.", "Übernimm beides in deinen Passwort-Manager und lösche diese Datei dann."),
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
  io.out(t(`✓ Setup code and key are in ${file}\n  Put them into your password manager, then delete the file.`, `✓ Setup-Code und Schlüssel stehen in ${file}\n  Übernimm sie in deinen Passwort-Manager und lösche die Datei dann.`));
}
