// SPDX-License-Identifier: AGPL-3.0-only
import { stringify } from "yaml";
import { z } from "zod";
import { utils } from "ssh2";
import { t } from "../../setup/i18n";
import { backend, need, type Answers, type AskContext, type SshLogin } from "../adapter";
import { DeployError } from "../release";
import { connectSsh, exec } from "../ssh";
import { askHost, hostKeyField } from "../ask";

const fields = {
  host: z.string().min(1),
  port: z.number().int().default(22),
  user: z.string().min(1),
  hostKey: hostKeyField,
  /** Folder on the server, relative to the home folder of the user. */
  path: z.string().regex(/^[\w./-]+$/, "may contain letters, digits and . _ - /").default("quarterstack"),
  /** caddy: a second container answers on ports 80 and 443 and gets the certificate. own: your web server passes requests on. */
  https: z.enum(["caddy", "own"]).default("caddy"),
  /** With https: own, the address your web server passes requests on to. */
  listen: z.string().regex(/^[\w.:[\]]+:\d+$/, "must look like 127.0.0.1:8080").default("127.0.0.1:8080"),
};

/** Values go through YAML, not a shell or an env file, so every character arrives as it is. */
const literal = (env: Record<string, string>) => Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v.replace(/\$/g, "$$$$")]));

export function composeFile(image: string, env: Record<string, string>, url: string, https: "caddy" | "own", listen: string, reviews?: { group: string; workDir: string }): string {
  return `# Written by Quarterstack; the next deployment overwrites it. Contains passwords and keys.\n# Additions of your own go into compose.override.yaml next to it.\n${stringify(
    {
      name: "quarterstack",
      services: {
        quarterstack: {
          image,
          restart: "unless-stopped",
          environment: literal(env),
          // Reviews start containers of their own, which takes access to Docker. Only when they are switched on.
          volumes: ["data:/data", ...(reviews ? ["/var/run/docker.sock:/var/run/docker.sock", `${reviews.workDir}:${reviews.workDir}`] : [])],
          ...(reviews && { group_add: [reviews.group] }),
          ...(https === "own" && { ports: [`${listen}:8080`] }),
        },
        ...(https === "caddy" && {
          caddy: {
            image: "caddy:2",
            restart: "unless-stopped",
            command: ["caddy", "reverse-proxy", "--from", new URL(url).host, "--to", "quarterstack:8080"],
            ports: ["80:80", "443:443"],
            volumes: ["caddy:/data"],
          },
        }),
      },
      volumes: { data: {}, ...(https === "caddy" && { caddy: {} }) },
    },
    { lineWidth: 0 },
  )}`;
}

const ASK_META = `fetch("http://127.0.0.1:8080/api/v1/meta").then(r=>r.text()).then(t=>console.log(t),e=>{console.error(String(e));process.exit(1)})`;

export const server = backend({
  type: "server",
  label: () => t("A server of your own", "Eigener Server"),
  hint: () => t("Rented, at home, or a virtual machine at any provider. It needs Docker and an SSH login. Everything works there.", "Gemietet, zu Hause oder eine virtuelle Maschine bei irgendeinem Anbieter. Er braucht Docker und einen SSH-Zugang. Dort funktioniert alles."),
  fields,
  hasDisk: true,
  servesWebApp: true,
  keepsRunning: () => true,
  // Exactly one proxy stands in front: Caddy or the server's own web server.
  defaults: { TRUST_PROXY: "true" },

  async deploy({ spec, env: given, image, release, secrets, check, out, wait }) {
    check(new Set());
    const privateKey = secrets.BACKEND_SSH_KEY;
    const client = await connectSsh({ ...spec, privateKey, password: privateKey ? undefined : need(secrets, "BACKEND_PASSWORD", "password of the SSH user; or BACKEND_SSH_KEY") }, "backend.hostKey");
    const dir = spec.path.startsWith("/") ? spec.path : `$HOME/${spec.path}`;
    const env = { ...given };
    const withReviews = env.REVIEW_RUNNER === "docker";
    const runner = image.replace(/quarterstack:([^:]+)$/, "quarterstack-runner:$1");
    if (withReviews) env.REVIEW_RUNNER_IMAGE ??= runner;
    const compose = `cd "${dir}" && docker compose`;
    const step = async (what: string, command: string, input?: string) => {
      try {
        return await exec(client, command, input);
      } catch (err) {
        throw new DeployError(`${what} on ${spec.host} failed: ${(err as Error).message}`);
      }
    };
    try {
      await step("Looking for Docker", "docker compose version --short && docker info --format '{{.ServerVersion}}'").catch((err: Error) => {
        throw new DeployError(`${err.message}\nThe server needs Docker with the compose plugin, and ${spec.user} has to be allowed to use it (group docker).`);
      });
      const registry = image.split("/")[0]!;
      const token = secrets.REGISTRY_TOKEN;
      if (token) await step(`Signing in to ${registry}`, `docker login ${registry} -u quarterstack --password-stdin`, token);
      try {
        for (const name of withReviews && env.REVIEW_RUNNER_IMAGE === runner ? [image, runner] : [image]) await step(`Downloading ${name}`, `docker pull --quiet ${name}`).catch((err: Error) => {
          throw /denied|unauthorized|403/i.test(err.message) ? new DeployError(`${name} is private. Add the secret REGISTRY_TOKEN with a classic GitHub token that has the scope read:packages.`) : err;
        });
      } finally {
        if (token) await exec(client, `docker logout ${registry}`).catch(() => {});
      }
      let reviews: { group: string; workDir: string } | undefined;
      if (withReviews) {
        env.REVIEW_WORK_DIR ??= `${await step("Creating the folder for reviews", `mkdir -p "${dir}/reviews" && cd "${dir}/reviews" && pwd`)}`;
        // The server process runs as user 1000 and has to write there.
        await step("Preparing the folder for reviews", `docker run --rm --user 0 --entrypoint chown -v "${env.REVIEW_WORK_DIR}:/work" ${image} 1000:1000 /work`);
        reviews = { group: await step("Reading the Docker group", "stat -c %g /var/run/docker.sock"), workDir: env.REVIEW_WORK_DIR };
      }
      // Up to here nothing has changed. The file replaces the old one in one move and is readable only for the user.
      await step("Writing compose.yaml", `mkdir -p "${dir}" && cd "${dir}" && umask 077 && cat > compose.yaml.new && mv compose.yaml.new compose.yaml`, composeFile(image, env, spec.url, spec.https, spec.listen, reviews));
      const before = await exec(client, `${compose} images -q quarterstack`).catch(() => "");
      await step("Starting", `${compose} up -d --remove-orphans`);
      out(`Server: ${image} started in ${spec.path}.`);

      let last = "";
      for (let i = 0; i < 20; i++) {
        await wait(3_000);
        last = await exec(client, `${compose} exec -T quarterstack node -e '${ASK_META}'`).catch((err: Error) => err.message);
        let meta: { version?: string; setupMode?: boolean } = {};
        try {
          meta = JSON.parse(last) as typeof meta;
        } catch {
          continue; // still starting
        }
        if (meta.version === release.version && !meta.setupMode) {
          const now = await exec(client, `${compose} images -q quarterstack`).catch(() => "");
          if (/^[0-9a-f]{12,}$/.test(before) && before !== now) await exec(client, `docker image rm ${before}`).catch(() => {}); // only the version it replaced
          const lookup = spec.https === "caddy" ? `Point the address ${new URL(spec.url).hostname} to this server (A or AAAA record) and open ports 80 and 443; the certificate then comes by itself.` : `Your web server has to pass ${spec.url} on to ${spec.listen}.`;
          return { seen: true, notes: [lookup] };
        }
        last = meta.setupMode ? "it is not fully configured" : `it answers as version ${meta.version}`;
      }
      const logs = await exec(client, `${compose} logs --no-color --tail 30 quarterstack`).catch(() => "");
      throw new DeployError(`The new backend does not work: ${last}\n${logs}\nThe web app was left as it is. To go back, enter the earlier version.`);
    } finally {
      client.end();
    }
  },

  ask: askServer,
});

async function askServer(ctx: AskContext): Promise<Answers> {
  const { iv, ssh } = ctx;
  for (;;) {
    const { host, port } = await askHost(iv, "server.host", t("Address of the server", "Adresse des Servers"), t("Name or IP address, for example 203.0.113.7", "Name oder IP-Adresse, zum Beispiel 203.0.113.7"), 22);
    const user = await iv.ask({ id: "server.user", q: t("User name for SSH", "Benutzername für SSH"), def: "root" });
    const how = await iv.choose({
      id: "server.how",
      q: t("How should your repository sign in to the server later?", "Wie soll sich dein Repository später am Server anmelden?"),
      options: [
        { value: "key", label: t("With a new SSH key", "Mit einem neuen SSH-Schlüssel"), hint: t("Recommended. You add one line on the server.", "Empfohlen. Du fügst auf dem Server eine Zeile hinzu.") },
        { value: "password", label: t("With the user's password", "Mit dem Passwort des Benutzers") },
      ],
      def: "key",
    });
    const secrets: Record<string, string> = {};
    if (how === "key") {
      const pair = await iv.once("server.pair", "one", () => utils.generateKeyPairSync("ed25519", { comment: "quarterstack-deployment" }));
      secrets.BACKEND_SSH_KEY = pair.private;
      await iv.pause({
        id: "server.keyadded",
        help: t(`Run this on the server, signed in as ${user}:`, `Führe das auf dem Server aus, angemeldet als ${user}:`) + `\n\n  mkdir -p ~/.ssh && echo '${pair.public.trim()}' >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys\n`,
        q: t("Done?", "Erledigt?"),
      });
    } else secrets.BACKEND_PASSWORD = await iv.secret({ id: "server.password", q: t("Password", "Passwort") });
    try {
      const { hostKey, docker } = await iv.once("server.try", [host, port, user, how, secrets.BACKEND_PASSWORD], async () => {
        const hostKey = await ssh.readHostKey(host, port);
        const login: SshLogin = { host, port, user, hostKey, privateKey: secrets.BACKEND_SSH_KEY, password: secrets.BACKEND_PASSWORD };
        return { hostKey, docker: await ssh.run(login, "docker compose version --short && docker info --format '{{.ServerVersion}}' >/dev/null").catch((err: Error) => {
          // A login that fails is reported as it is; anything else means Docker.
          if (!(err instanceof DeployError) || err.message.startsWith(host) || err.message.includes(`${host}:${port}`)) throw err;
          throw new DeployError(t(`Signing in works, but Docker is missing there or ${user} may not use it (group docker): ${err.message}`, `Die Anmeldung klappt, aber Docker fehlt dort oder ${user} darf es nicht benutzen (Gruppe docker): ${err.message}`));
        }) };
      });
      iv.info(t(`✓ Signed in, Docker Compose ${docker} is there.`, `✓ Anmeldung klappt, Docker Compose ${docker} ist da.`));
      const https = await iv.choose({
        id: "server.https",
        help: t("The web address needs a certificate (https).", "Die Webadresse braucht ein Zertifikat (https)."),
        q: t("Does a web server such as nginx or Traefik run on this server already?", "Läuft auf diesem Server schon ein Webserver wie nginx oder Traefik?"),
        options: [
          { value: "caddy", label: t("No", "Nein"), hint: t("Then Quarterstack brings one along that also gets the certificate.", "Dann bringt Quarterstack einen mit, der auch das Zertifikat holt.") },
          { value: "own", label: t("Yes", "Ja"), hint: t("Then you point it to 127.0.0.1:8080 yourself.", "Dann leitest du ihn selbst auf 127.0.0.1:8080 weiter.") },
        ],
      });
      return { fields: { host, ...(port !== 22 && { port }), user, hostKey, https }, secrets, summary: `${user}@${host}, Docker` };
    } catch (err) {
      if (!(err instanceof DeployError)) throw err;
      iv.info(`✗ ${err.message}`);
      iv.forget("server.host", "server.user", "server.how", "server.password", "server.keyadded");
    }
  }
}
