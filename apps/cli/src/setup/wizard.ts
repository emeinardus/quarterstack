// SPDX-License-Identifier: AGPL-3.0-only
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { generateInstanceSecrets, generateVapidKeys, INSTANCE_KEYS, keepInstanceKeys, parseEnvFile, updateEnvFile } from "@quarterstack/config";
import { firstAccountCode } from "@quarterstack/core";
import type { SshTools } from "../deploy/adapter";
import { BACKENDS } from "../deploy/backends";
import { FRONTENDS, WITH_BACKEND } from "../deploy/frontends";
import { DeployError, type Http } from "../deploy/release";
import { composeFile } from "../deploy/backends/server";
import { defaultSource } from "../deploy/spec";
import { newerReleases } from "../deploy/update";
import { isForeign, siteOf, suggestApiAddress, toAddress } from "./address";
import { t, type Lang } from "./i18n";
import { busy, Interview, menu, type TerminalIo } from "./interview";
import { DATABASES } from "./registry";
import { askRepository, latestRun, publish, redeploy, watchDeployment, type GhProgram, type RepositoryAnswer } from "./repository";
import { SetupAbort, type DatabaseAnswer, type Fetch } from "./types";

export interface WizardDeps {
  io: TerminalIo;
  fetch: Fetch;
  gh: GhProgram;
  ssh: SshTools;
  tryDatabase(url: string): Promise<string | null>;
  /** Whether an instance keeps its data there already. */
  holdsInstance?(url: string): Promise<boolean>;
  /** The one folder everything is written to. */
  folder: string;
  /** An instance or checkout in the current folder: the way "here" then stays there. */
  envFile?: string;
  /** Uploads the web app from this computer, for web space that GitHub does not reach. */
  uploadHere?(online: OnlinePlan, out: (line: string) => void): Promise<void>;
  /** Another repository to take Quarterstack from (a fork). */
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

export type OnlinePlan = Omit<Parameters<typeof publish>[2], "values"> & { url: string };

interface Plan {
  way: Way;
  parts: Part[];
  /** Everything but DATABASE_URL and the instance's own keys. */
  values: Record<string, string>;
  database: DatabaseAnswer;
  online?: OnlinePlan;
  /** On this computer: whether HTTPS comes along or is there already. */
  proxy?: "caddy" | "own";
  /** What happens after agreeing. */
  consequence: string;
}

const BLOCK = "─".repeat(64);

/** The first thing, before anything is said in one of the two. English unless somebody chooses otherwise. */
export async function askLanguage(io: TerminalIo): Promise<Lang> {
  io.welcome?.([]);
  io.out("Language / Sprache", "question");
  for (;;) {
    const a = await menu(io, "Enter: English   2: Deutsch > ", [["", "English"], ["2", "Deutsch"]]);
    if (/^(|1|en|english)$/i.test(a)) return "en";
    if (/^(2|de|deutsch)$/i.test(a)) return "de";
  }
}

/**
 * qs setup. One question at a time, in the order people think: how, where, under which address, which data, who signs
 * in. Everything entered is tried out at once, nothing is changed before the summary is confirmed, and every answer
 * can be changed until then and after a failure.
 */
export async function runWizard(deps: WizardDeps): Promise<WizardResult> {
  const { io } = deps;
  const iv = new Interview(io);
  const large = process.platform === "darwin" ? "Cmd" : t("Ctrl", "Strg");
  const intro = [
    t("This sets up your Quarterstack, one question at a time.", "Hier richtest du dein Quarterstack ein, eine Frage nach der anderen."),
    t("Nothing is created or changed before you agree at the end.", "Es wird nichts angelegt oder geändert, bevor du am Ende zustimmst."),
    "",
    io.select
      ? t(`•  < goes one question back, Ctrl+C quits.\n•  Text too small? ${large} and + makes it larger.`, `•  < geht eine Frage zurück, Strg+C beendet.\n•  Schrift zu klein? ${large} und + macht sie größer.`)
      : t("Enter takes the suggestion in [ ]. < goes one question back. Ctrl+C quits.", "Enter übernimmt den Vorschlag in [ ]. < geht eine Frage zurück. Strg+C beendet."),
    t(`•  Everything that is written goes into one folder:\n   ${deps.folder}`, `•  Alles, was dabei gespeichert wird, liegt in einem Ordner:\n   ${deps.folder}`),
  ];
  if (io.welcome) io.welcome(intro);
  else [t("Setting up Quarterstack", "Quarterstack einrichten"), BLOCK, ...intro].forEach((l) => io.out(l));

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
  const title = t("Summary", "Zusammenfassung");
  if (io.summary) io.summary(title, plan.parts);
  else {
    io.out(`\n${BLOCK}\n${title}\n`);
    const width = Math.max(...plan.parts.map((p) => p.title.length)) + 2;
    plan.parts.forEach((p, i) => p.lines.forEach((line, n) => io.out(n ? `     ${"".padEnd(width)}${line}` : `  ${i + 1}  ${p.title.padEnd(width)}${line}`)));
  }
  io.out(`\n${plan.consequence}`, "help");
  for (;;) {
    const a = await menu(io, t(`\nEnter: go ahead   1-${plan.parts.length}: change this part > `, `\nEnter: loslegen   1-${plan.parts.length}: diesen Teil ändern > `), [
      ["", t("Go ahead", "Loslegen")],
      ...plan.parts.map((p, i): [string, string] => [String(i + 1), t(`Change: ${p.title}`, `Ändern: ${p.title}`)]),
    ]);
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
  iv.section("way", "");
  const way = await iv.choose<Way>({
    id: "way",
    q: t("How should Quarterstack run?", "Wie soll Quarterstack laufen?"),
    options: [
      {
        value: "online",
        label: t("Online, set up for me", "Online, fertig eingerichtet"),
        hint: t("You choose where: a server of your own, Vercel, web space and so on. Quarterstack puts everything there and brings updates.", "Du wählst, wo: eigener Server, Vercel, Webspace und so weiter. Quarterstack bringt alles dorthin und holt Updates."),
      },
      {
        value: "here",
        label: t("On this computer or server, with Docker", "Auf diesem Rechner oder Server, mit Docker"),
        hint: t("Writes the configuration. You start it with one command.", "Schreibt die Konfiguration. Du startest es mit einem Befehl."),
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

async function askOnline(iv: Interview, deps: WizardDeps): Promise<Plan> {
  const { fetch, ssh } = deps;

  iv.section("ready", t("What you need", "Was du brauchst"));
  await iv.pause({
    id: "ready",
    help: t(
      `It goes quickest when this is ready:
• A GitHub account.
• A place for the backend: a server of your own with Docker, a Vercel account, or another platform.
• A domain, and access to its DNS settings.
• If the web app goes to web space: the web space should already exist, with the address you want (deck.example.org, say) created there and HTTPS switched on. You also need its FTP or SFTP login.
• A PostgreSQL database and its link, for example a free one at https://neon.com. Not needed on a server of your own.`,
      `Am schnellsten geht es, wenn das bereitliegt:
• Ein GitHub-Konto.
• Ein Platz fürs Backend: ein eigener Server mit Docker, ein Vercel-Konto oder eine andere Plattform.
• Eine Domain und Zugriff auf ihre DNS-Einstellungen.
• Falls die Web-App auf einen Webspace soll: Der Webspace sollte schon existieren, mit der gewünschten Adresse (zum Beispiel deck.example.org) darauf angelegt und HTTPS eingeschaltet. Dazu brauchst du die FTP- oder SFTP-Zugangsdaten.
• Eine PostgreSQL-Datenbank und ihr Link, zum Beispiel eine kostenlose bei https://neon.com. Auf einem eigenen Server nicht nötig.`,
    ),
    q: t("Ready? You can also create the rest on the way.", "Kann es losgehen? Den Rest kannst du auch unterwegs anlegen."),
  });

  iv.section("github", "GitHub", t("A repository of yours deploys Quarterstack and proposes new versions.", "Ein Repository von dir veröffentlicht Quarterstack und schlägt neue Versionen vor."), [1, 5]);
  const answer = await askRepository(iv, fetch, deps.gh, deps.source);
  const version = await iv.once("version", answer.source, async () => (await newerReleases(fetch as unknown as Http, answer.source, "0.0.0", answer.readToken))[0]?.version ?? "edge");

  iv.section("backend", t("Backend", "Backend"), t("The part that works: data, sign-in, GitHub, digest.", "Der Teil, der arbeitet: Daten, Anmeldung, GitHub, Tagesüberblick."), [2, 5]);
  const backends = BACKENDS.filter((b) => b.ask);
  const backendType = await iv.choose({ id: "backend.place", q: t("Where should the backend run?", "Wo soll das Backend laufen?"), options: backends.map((b) => ({ value: b.type, label: b.label(), hint: b.hint() })) });
  const backend = backends.find((b) => b.type === backendType)!;
  const b = await backend.ask!({ iv, fetch, ssh, url: "" });
  if (backend.type === "server" && answer.readToken) {
    b.secrets.REGISTRY_TOKEN = await iv.secret({
      id: "server.image",
      help: t("Quarterstack is private, so the server needs a token for the program image as well (the right is preselected):", "Quarterstack ist privat, deshalb braucht auch der Server ein Token für das Programm-Image (das Recht ist vorausgewählt):") + "\nhttps://github.com/settings/tokens/new?scopes=read:packages&description=Quarterstack%20image",
      q: t("Token for the image", "Token für das Image"),
    });
  }

  iv.section("web", t("Web app", "Web-App"), t("The part you see in the browser.", "Der Teil, den du im Browser siehst."), [3, 5]);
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
    q: t("Under which address do you want to open Quarterstack?", "Unter welcher Adresse willst du Quarterstack öffnen?"),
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

  iv.section("database", t("Database", "Datenbank"), t("Where your tasks, notes and settings are stored.", "Dort werden deine Aufgaben, Notizen und Einstellungen gespeichert."), [4, 5]);
  const keepsRunning = backend.keepsRunning(b.fields as never) !== false;
  const database = await askDatabase(iv, deps, backend.hasDisk ? "/data" : null, true, !keepsRunning, answer.keepKeys);

  iv.section("signin", t("Sign-in", "Anmeldung"), undefined, [5, 5]);
  const signin = await askSignIn(iv, url, `${api}/api`, { reviews: !!backend.hasDisk });

  return {
    way: "online",
    values: { ...signin.values, QS_PUBLIC_URL: url, ...(!together && { QS_API_URL: `${api}/api` }), ...(!keepsRunning && { CRON_SECRET: "" }) },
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
    consequence: t("When you agree, the repository is created and deploys Quarterstack. This takes about three minutes.", "Wenn du zustimmst, wird das Repository angelegt, und es veröffentlicht Quarterstack. Das dauert etwa drei Minuten."),
  };
}

function checkSite(v: string, vercelName: boolean): string | null {
  if (!URL.canParse(v) || !new URL(v).hostname.includes(".")) return t("That is no complete address. Example: deck.example.org", "Das ist keine vollständige Adresse. Beispiel: deck.example.org");
  const u = new URL(v);
  if (u.protocol !== "https:") return t("The address has to start with https://", "Die Adresse muss mit https:// beginnen.");
  if (u.pathname !== "/" || u.search) return t(`Quarterstack needs an address of its own, without anything behind ${u.hostname}.`, `Quarterstack braucht eine eigene Adresse, ohne etwas hinter ${u.hostname}.`);
  if (isForeign(u.hostname) && !(vercelName && u.hostname.endsWith(".vercel.app"))) {
    return t(`${u.hostname} belongs to the hosting company, so you cannot create names there. Please take a name below your own domain.`, `${u.hostname} gehört dem Anbieter, dort kannst du keine eigenen Namen anlegen. Bitte nimm einen Namen unter deiner eigenen Domain.`);
  }
  return null;
}

async function askManual(iv: Interview, deps: WizardDeps, way: "here" | "file"): Promise<Plan> {
  iv.section("address", t("Address", "Adresse"), undefined, [1, 3]);
  const check = (v: string) => (URL.canParse(v) && /^https?:$/.test(new URL(v).protocol) ? null : t("That is no address. Example: https://deck.example.org", "Das ist keine Adresse. Beispiel: https://deck.example.org"));
  const url = await iv.ask({
    id: "url",
    help: way === "here" ? t("For trying it out on this computer, the suggestion is right. For others to reach it, enter the address it gets.", "Zum Ausprobieren auf diesem Rechner passt der Vorschlag. Sollen andere es erreichen, gib die Adresse ein, die es bekommt.") : undefined,
    q: t("Under which address do you want to open Quarterstack?", "Unter welcher Adresse willst du Quarterstack öffnen?"),
    ...(way === "here" && { def: "http://localhost:8080" }),
    clean: toAddress,
    check,
  });
  let api = url;
  let functions = false;
  let proxy: "caddy" | "own" = "own";
  if (way === "here" && !deps.envFile && url.startsWith("https:")) {
    proxy = await iv.choose({
      id: "proxy",
      q: t("Is there already a web server such as nginx, Caddy or Traefik on this machine?", "Läuft auf diesem Rechner schon ein Webserver wie nginx, Caddy oder Traefik?"),
      options: [
        { value: "caddy", label: t("No, set one up for me", "Nein, richte einen ein"), hint: t("Caddy gets the certificate for HTTPS by itself. Ports 80 and 443 have to be free and reachable.", "Caddy holt das Zertifikat für HTTPS selbst. Die Ports 80 und 443 müssen frei und erreichbar sein.") },
        { value: "own", label: t("Yes", "Ja"), hint: t("Let it pass the address on to 127.0.0.1:8080.", "Leite die Adresse darin an 127.0.0.1:8080 weiter.") },
      ],
    });
  }
  if (way === "file") {
    if (await iv.confirm({ id: "split", help: t("The container shows the web app and answers the API under one address.", "Der Container zeigt die Web-App und beantwortet die API unter einer Adresse."), q: t("Do you want to host the web app separately?", "Willst du die Web-App getrennt hosten?"), def: false })) {
      api = await iv.ask({ id: "api", q: t("Address of the backend", "Adresse des Backends"), def: suggestApiAddress(url), clean: (v) => toAddress(v).replace(/\/api$/, ""), check });
    }
    functions = await iv.confirm({ id: "functions", q: t("Does the backend run as a function that sleeps between requests (AWS Lambda, Azure Functions, ...)?", "Läuft das Backend als Funktion, die zwischen den Anfragen schläft (AWS Lambda, Azure Functions, ...)?"), def: false });
  }

  iv.section("database", t("Database", "Datenbank"), undefined, [2, 3]);
  const beside = way === "here" && deps.envFile;
  const database = await askDatabase(iv, deps, beside ? dirname(resolve(beside)) : functions ? null : "/data", !beside, functions, !!beside);

  iv.section("signin", t("Sign-in", "Anmeldung"), undefined, [3, 3]);
  const signin = await askSignIn(iv, url, `${api}/api`, { reviews: !functions });
  const file = targetFile(deps, way, url);
  return {
    way,
    values: { ...signin.values, QS_PUBLIC_URL: url, ...(api !== url && { QS_API_URL: `${api}/api`, CORS_ORIGINS: new URL(url).origin }), ...(functions && { SCHEDULER: "off", CRON_SECRET: "" }) },
    database,
    proxy,
    parts: [
      { id: "address", title: t("Address", "Adresse"), lines: [url, ...(api !== url ? [api] : [])] },
      { id: "database", title: t("Database", "Datenbank"), lines: [database.summary] },
      { id: "signin", title: t("Sign-in", "Anmeldung"), lines: signin.summary },
    ],
    consequence: t(`When you agree, ${file} is written.`, `Wenn du zustimmst, wird ${file} geschrieben.`),
  };
}

/** Where an instance or a checkout is already, its own file; otherwise a folder of its own in the one folder for everything. */
function targetFile({ envFile, folder }: WizardDeps, way: "here" | "file", url: string): string {
  if (envFile) return way === "here" ? envFile : join(dirname(envFile), "quarterstack.platform.env");
  const name = new URL(url).hostname;
  return join(folder, name, way === "here" ? "compose.yaml" : "platform.env");
}

async function askDatabase(iv: Interview, deps: WizardDeps, dataFolder: string | null, fixedFolder: boolean, serverless: boolean, sameInstance = false): Promise<DatabaseAnswer> {
  const options = DATABASES.filter((d) => dataFolder || !d.needsDisk);
  for (;;) {
    const id = await iv.choose({ id: "db.place", q: t("Where should the data be stored?", "Wo sollen die Daten gespeichert werden?"), options: options.map((d) => ({ value: d.id, label: d.label(), hint: d.hint() })) });
    const answer = await options.find((d) => d.id === id)!.ask({ iv, fetch: deps.fetch, dataFolder, fixedFolder, serverless, tryDatabase: deps.tryDatabase });
    const { link } = answer;
    if (!link || sameInstance || !deps.holdsInstance || !(await iv.once("db.holds", link, () => deps.holdsInstance!(link)))) return answer;
    const what = await iv.choose({
      id: "db.existing",
      help: t("This database already belongs to a Quarterstack, with its accounts and data.", "Diese Datenbank gehört schon zu einem Quarterstack, mit dessen Accounts und Daten."),
      q: t("What do you want to do?", "Was möchtest du tun?"),
      options: [
        { value: "other", label: t("Use another, empty database", "Eine andere, leere Datenbank nehmen"), hint: t("For a fresh start. You can also empty this one at your provider and enter its link again.", "Für einen Neuanfang. Du kannst auch diese bei deinem Anbieter leeren und den Link noch einmal eingeben.") },
        { value: "keep", label: t("Go on with this data", "Mit diesen Daten weitermachen"), hint: t("You sign in with your former account.", "Du meldest dich mit deinem bisherigen Account an.") },
      ],
    });
    if (what === "other") {
      iv.forget("db.place", "db.link", "db.existing");
      continue;
    }
    const formerKey = await iv.secret({
      id: "db.formerkey",
      help: t("The connections in it (GitHub, cloud accounts) are encrypted with the key of the former setup. It is in the keys file that the wizard wrote then. Without it you connect them again.", "Die Verbindungen darin (GitHub, Cloud-Konten) sind mit dem Schlüssel der früheren Einrichtung verschlüsselt. Er steht in der Schlüssel-Datei, die der Assistent damals geschrieben hat. Ohne ihn verbindest du sie neu."),
      q: t("Former encryption key (empty: I do not have it)", "Früherer Schlüssel (leer: habe ich nicht)"),
      optional: true,
      check: (v) => (Buffer.from(v, "base64").length === 32 ? null : t("That is no such key. It has 44 characters and ends in =.", "Das ist kein solcher Schlüssel. Er hat 44 Zeichen und endet mit =.")),
    });
    return { ...answer, summary: `${answer.summary} (${t("with its data", "mit ihren Daten")})`, existing: true, ...(formerKey && { formerKey }) };
  }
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
    help: t("Quarterstack shows your repositories, pull requests and releases once GitHub is connected.", "Mit verbundenem GitHub zeigt Quarterstack deine Repositories, Pull Requests und Releases."),
    q: t("Connect GitHub now?", "GitHub jetzt verbinden?"),
    options: [
      { value: "later", label: t("Later", "Später"), hint: t("Quarterstack works without it too. Run qs setup again for it.", "Quarterstack läuft auch ohne. Starte dafür qs setup noch einmal.") },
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
        (github === "app" ? t("Create the GitHub App here (its permissions: https://github.com/emeinardus/quarterstack-docs/blob/main/content/en/github.md):", "Lege die GitHub-App hier an (ihre Rechte: https://github.com/emeinardus/quarterstack-docs/blob/main/content/de/github.md):") + " https://github.com/settings/apps/new" : t("Create the OAuth app here:", "Lege die OAuth-App hier an:") + " https://github.com/settings/applications/new") +
        `\n  Application name:            Quarterstack\n  Homepage URL:                ${url}\n  Callback URL (Redirect URI): ${callback}\n` +
        (github === "oauth" ? t("Leave everything else as it is, \"Expire user access tokens\" too. ", "Alles andere lässt du, wie es ist, auch „Expire user access tokens“. ") : "") +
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
      values.MAIL_FROM = await iv.ask({ id: "si.from", q: t("Sender", "Absender"), def: `Quarterstack <quarterstack@${siteOf(new URL(url).hostname)}>` });
      summary.push(t(`e-mails through ${mail}`, `E-Mails über ${mail}`));
    }
    if (await iv.confirm({ id: "si.push", q: t("Push notifications in the browser and on the phone?", "Push-Nachrichten im Browser und auf dem Handy?"), def: false })) {
      Object.assign(values, { WEB_PUSH: "on" }, await iv.once("vapid", "one", generateVapidKeys));
      const contact = await iv.ask({ id: "si.contact", q: t("E-mail address for the push services (empty: the address of Quarterstack)", "E-Mail-Adresse für die Push-Dienste (leer: die Adresse von Quarterstack)"), optional: true, check: (v) => (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.replace(/^mailto:/, "")) ? null : t("That is no e-mail address.", "Das ist keine E-Mail-Adresse.")) });
      if (contact) values.VAPID_SUBJECT = `mailto:${contact.replace(/^mailto:/, "")}`;
      summary.push(t("push notifications", "Push-Nachrichten"));
    }
    if (await iv.confirm({ id: "si.oidc", q: t("Single sign-on with a service of your own (Keycloak, Authentik, Entra, Google, ...)?", "Single Sign-On mit einem eigenen Dienst (Keycloak, Authentik, Entra, Google, ...)?"), def: false })) {
      values.OIDC_ISSUER = await iv.ask({ id: "si.issuer", help: t("Register Quarterstack there with this redirect address:", "Trage Quarterstack dort mit dieser Redirect-Adresse ein:") + `\n  ${api}/v1/auth/oidc/callback`, q: "Issuer URL", clean: toAddress, check: (v) => (URL.canParse(v) ? null : t("That is no address.", "Das ist keine Adresse.")) });
      values.OIDC_CLIENT_ID = await iv.ask({ id: "si.oidcid", q: "Client ID" });
      values.OIDC_CLIENT_SECRET = await iv.secret({ id: "si.oidcsecret", q: "Client secret" });
      const label = await iv.ask({ id: "si.oidcname", q: t("Text on the button", "Text auf dem Knopf"), def: "Single Sign-On" });
      if (label !== "Single Sign-On") values.OIDC_DISPLAY_NAME = label;
      methods.push("oidc");
      names.push(label);
    }
    if (reviews && (await iv.confirm({ id: "si.reviews", help: t("Claude then runs on the server with your own subscription. For that, Quarterstack gets access to Docker, which means full control over the server.", "Claude läuft dann mit deinem eigenen Abo auf dem Server. Dafür bekommt Quarterstack Zugriff auf Docker und damit die volle Kontrolle über den Server."), q: t("Let Claude review pull requests?", "Pull Requests von Claude prüfen lassen?"), def: false }))) {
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
  if (plan.database.formerKey) values.ENCRYPTION_KEY = plan.database.formerKey;
  mkdirSync(deps.folder, { recursive: true });
  if (plan.way !== "online") return applyFile(iv, plan, values, deps);
  await applyOnline(iv, plan.online!, values, deps, !!plan.database.existing);
  return { way: plan.way, values };
}

/** Configuration that is there already, from either kind of file. */
function readConfiguration(file: string): Record<string, string> {
  if (!existsSync(file)) return {};
  const text = readFileSync(file, "utf8");
  if (!file.endsWith(".yaml")) return parseEnvFile(text);
  const env = (parseYaml(text) as { services?: { quarterstack?: { environment?: Record<string, unknown> } } } | null)?.services?.quarterstack?.environment ?? {};
  return Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v).replaceAll("$$", "$")]));
}

function applyFile(iv: Interview, plan: Plan, values: Record<string, string>, deps: WizardDeps): WizardResult {
  const { io } = iv;
  const { envFile } = deps;
  const url = values.QS_PUBLIC_URL!;
  const file = targetFile(deps, plan.way as "here" | "file", url);
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  const known = readConfiguration(file);
  const elsewhere = Object.keys(known).filter((k) => k.endsWith("_FILE") && known[k]).map((k) => k.slice(0, -5));
  const kept = keepInstanceKeys(values, known, elsewhere);
  if (plan.database.formerKey) kept.ENCRYPTION_KEY = plan.database.formerKey;
  if (INSTANCE_KEYS.some((k) => known[k] && kept[k] === known[k])) io.out(t("An instance is set up here already. Its own keys stay as they are, so its data stays readable.", "Hier ist schon eine Instanz eingerichtet. Ihre Schlüssel bleiben, wie sie sind, damit ihre Daten lesbar bleiben."));
  mkdirSync(dirname(resolve(file)), { recursive: true });
  if (before && plan.way === "here") copyFileSync(file, `${file}.bak`);
  const backup = before ? t(` The file before is ${file}.bak.`, ` Die Datei davor ist ${file}.bak.`) : "";
  const next: string[] = [];
  if (plan.way === "here" && envFile) {
    writeFileSync(file, updateEnvFile(before ?? "# Quarterstack configuration, written by qs setup\n", kept), { mode: 0o600 });
    io.out(t(`✓ Wrote ${file}.${backup}`, `✓ ${file} geschrieben.${backup}`));
    next.push(t("Start it with: docker compose up -d   (it runs already? docker compose restart quarterstack)", "Starte es mit: docker compose up -d   (läuft es schon? docker compose restart quarterstack)"));
  } else if (plan.way === "here") {
    const source = deps.source ?? defaultSource();
    const { hostname, port } = new URL(url);
    const listen = `${plan.proxy === "own" && (url.startsWith("https:") || /^(localhost|127\.)/.test(hostname)) ? "127.0.0.1" : "0.0.0.0"}:${url.startsWith("https:") ? 8080 : port || 80}`;
    const env = { ...kept, ...(url.startsWith("https:") && { TRUST_PROXY: "true" }) };
    writeFileSync(file, composeFile(`ghcr.io/${source.split("/")[0]!.toLowerCase()}/quarterstack:edge`, env, url, plan.proxy ?? "own", listen), { mode: 0o600 });
    io.out(t(`✓ Wrote ${file}.${backup} It contains passwords and keys.`, `✓ ${file} geschrieben.${backup} Sie enthält Passwörter und Schlüssel.`));
    next.push(t("Start it with these two commands (Docker has to run):", "Starte es mit diesen zwei Befehlen (Docker muss laufen):"), `  cd "${dirname(resolve(file))}"`, "  docker compose up -d", "", t(`Then open ${url}`, `Öffne dann ${url}`));
  } else {
    writeFileSync(file, updateEnvFile("# Import these variables into your platform, then delete this file.\n", kept), { mode: 0o600 });
    io.out(t(`✓ Wrote ${file}. It contains passwords: import it into the environment variables of your platform, then delete it.`, `✓ ${file} geschrieben. Sie enthält Passwörter: Übernimm sie in die Umgebungsvariablen deiner Plattform und lösche sie danach.`));
    next.push(t("Container: ghcr.io, image quarterstack, port 8080. Functions: quarterstack-serverless.zip of a release. More: https://github.com/emeinardus/quarterstack-docs/blob/main/content/en/deployment.md", "Container: ghcr.io, Image quarterstack, Port 8080. Funktionen: quarterstack-serverless.zip eines Release. Mehr: https://github.com/emeinardus/quarterstack-docs/blob/main/content/de/deployment.md"));
    if (kept.SCHEDULER === "off") {
      const api = kept.QS_API_URL ?? `${kept.QS_PUBLIC_URL}/api`;
      next.push(t("Let a cron service call these addresses every minute, with the header Authorization: Bearer <CRON_SECRET from the file>:", "Lass einen Cron-Dienst diese Adressen jede Minute aufrufen, mit dem Header Authorization: Bearer <CRON_SECRET aus der Datei>:"));
      for (const job of ["digest", "usage"]) next.push(`  ${api}/v1/internal/${job}/run`);
    }
  }
  if (!plan.database.existing) next.push(kept.SESSION_SECRET ? t(`\nYou need this code once, for your account: ${firstAccountCode(kept.SESSION_SECRET)}`, `\nDiesen Code brauchst du einmal, für deinen Account: ${firstAccountCode(kept.SESSION_SECRET)}`) : t("\nThe log of the instance shows the code for the first account.", "\nDen Code für den ersten Account zeigt das Log der Instanz."));
  finish(io, t("Next steps", "Nächste Schritte"), next);
  return { way: plan.way, values: kept };
}

function finish(io: TerminalIo, title: string, lines: string[]) {
  if (io.finale) return io.finale(title, lines);
  io.out(`\n${BLOCK}`);
  for (const line of lines) io.out(line);
}

/** GitHub's computers are sometimes turned away by a hosting company that this computer reaches without trouble. */
const NOT_REACHED = /timed out|no answer|ECONN|ETIMEDOUT|EHOSTUNREACH/i;

async function applyOnline(iv: Interview, online: OnlinePlan, values: Record<string, string>, deps: WizardDeps, existingData: boolean): Promise<void> {
  const { io } = iv;
  const { fetch, wait } = deps;
  const { answer, url } = online;
  let last = await latestRun(fetch, answer);
  await busy(io, t("Setting up the repository", "Repository wird eingerichtet"), () => publish(iv, fetch, { ...online, values }));
  if (!answer.keepKeys) saveKeys(io, deps.folder, answer, url, values, existingData);

  const todoList = (todo: string[]) => todo.forEach((x) => io.out(explain(x).replace(/^/gm, "  "), "help"));
  const actions = `https://github.com/${answer.repo}/actions`;
  for (;;) {
    let ticks = 0;
    if (!io.busy) io.out(t("\nDeploying. This takes about three minutes ...", "\nWird veröffentlicht. Das dauert etwa drei Minuten ..."));
    const run = await busy(io, t("Deploying, this takes about three minutes", "Wird veröffentlicht, das dauert etwa drei Minuten"), () =>
      watchDeployment(fetch, answer, last, () => void (!io.busy && ++ticks % 12 === 0 && io.out(`  ... ${ticks / 12} min`)), wait));
    if (!run) return finish(io, t("Almost", "Fast fertig"), [t(`It is still running or has not started: ${actions}`, `Es läuft noch oder hat nicht begonnen: ${actions}`)]);
    last = await latestRun(fetch, answer);
    if (!run.ok) {
      io.out(t("\n✗ The deployment failed:", "\n✗ Die Veröffentlichung ist fehlgeschlagen:"));
      for (const e of run.errors) io.out(e.replace(/^/gm, "  "));
      io.out(`  ${run.url}`);
      const webspace = ["sftp", "ftps"].includes(online.frontend.type) && run.errors.some((e) => NOT_REACHED.test(e));
      if (webspace) io.out(t("\nThe backend is done; only the web app is missing. GitHub did not reach your web space. That often passes by itself, so trying again helps. This computer reached it before and can upload the files as well.", "\nDas Backend ist fertig, nur die Web-App fehlt noch. GitHub hat deinen Webspace nicht erreicht. Oft geht das von selbst vorbei, ein neuer Versuch hilft dann. Dieser Rechner hat ihn vorhin erreicht und kann die Dateien auch hochladen."), "help");
      if (run.todo.length) {
        io.out(t("\nThis is left for you in any case:", "\nDas bleibt in jedem Fall für dich zu tun:"));
        todoList(run.todo);
      }
      const upload = webspace && deps.uploadHere;
      const next = await menu(io, t(`\nEnter: try again   2: change my answers${upload ? "   3: upload from this computer" : ""} > `, `\nEnter: noch einmal versuchen   2: meine Angaben ändern${upload ? "   3: von diesem Rechner hochladen" : ""} > `), [
        ["", t("Try again", "Noch einmal versuchen")],
        ...(upload ? [["3", t("Upload the web app from this computer", "Web-App von diesem Rechner hochladen")] as [string, string]] : []),
        ["2", t("Change my answers", "Meine Angaben ändern")],
      ]);
      if (next === "2") throw new SetupAbort(t("Choose what you want to change.", "Wähle, was du ändern willst."));
      if (next === "3" && upload) {
        const lines: string[] = [];
        await busy(io, t("Uploading", "Lade hoch"), () => upload(online, (l) => void lines.push(l)));
        for (const l of lines) io.out(`✓ ${l}`);
        if (!run.todo.length) break;
        io.out(t("\nThis is left for you to do:", "\nDas bleibt für dich zu tun:"));
        todoList(run.todo);
        break;
      }
      await redeploy(fetch, answer);
      continue;
    }
    if (!run.todo.length) break;
    io.out(t("\n✓ Deployed. This is left for you to do:", "\n✓ Veröffentlicht. Das bleibt für dich zu tun:"));
    todoList(run.todo);
    const later = await menu(io, t("\nEnter: done, check again   2: later > ", "\nEnter: erledigt, noch einmal prüfen   2: später > "), [["", t("Done, check again", "Erledigt, noch einmal prüfen")], ["2", t("Later", "Später")]]);
    if (later === "2") {
      io.out(t(`To check again later: ${actions}, Deploy, "Run workflow".`, `Später noch einmal prüfen: ${actions}, Deploy, „Run workflow“.`));
      break;
    }
    await redeploy(fetch, answer);
  }
  finish(io, t("Done!", "Fertig!"), existingData || answer.keepKeys
    ? [t(`Open ${url} and sign in as before.`, `Öffne ${url} und melde dich an wie bisher.`)]
    : [t(`1. Open ${url} and create your account.`, `1. Öffne ${url} und lege deinen Account an.`), t(`2. You need the setup code for it. It is in ${keysFile(deps.folder, answer)}`, `2. Dafür brauchst du den Setup-Code. Er steht in ${keysFile(deps.folder, answer)}`), t("3. Put code and key into your password manager and delete the file.", "3. Übernimm Code und Schlüssel in deinen Passwort-Manager und lösche die Datei.")]);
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

const keysFile = (folder: string, { repo }: RepositoryAnswer) => join(resolve(folder), repo.split("/")[1]!, "keys.txt");

/** In a file instead of on the screen: people send each other what a terminal shows. */
function saveKeys(io: TerminalIo, folder: string, answer: RepositoryAnswer, url: string, values: Record<string, string>, existingData: boolean) {
  const file = keysFile(folder, answer);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    [
      `Quarterstack, ${url}`,
      "",
      ...(existingData ? [] : [t("Setup code, needed once for the first account:", "Setup-Code, einmal nötig für den ersten Account:"), firstAccountCode(values.SESSION_SECRET!), ""]),
      t("Encryption key. Without it, the stored tokens in a backup of the database are unreadable:", "Schlüssel. Ohne ihn sind die gespeicherten Tokens in einer Sicherung der Datenbank nicht lesbar:"),
      values.ENCRYPTION_KEY!,
      "",
      t("Put this into your password manager, then delete this file.", "Übernimm das in deinen Passwort-Manager und lösche diese Datei dann."),
      ...(/onedrive|dropbox|icloud|google ?drive/i.test(file) ? [t("This folder is copied to a cloud service, so do not leave the file lying here.", "Dieser Ordner wird in einen Cloud-Dienst kopiert, lass die Datei also nicht liegen.")] : []),
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
  io.out(t(`✓ Setup code and key are in ${file}`, `✓ Setup-Code und Schlüssel stehen in ${file}`));
}
