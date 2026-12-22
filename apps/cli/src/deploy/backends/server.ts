// SPDX-License-Identifier: AGPL-3.0-only
import { stringify } from "yaml";
import { z } from "zod";
import { backend, need, type AskContext, type SshLogin } from "../adapter";
import { DeployError } from "../release";
import { connectSsh, exec } from "../ssh";
import { askSshServer, hostKeyField } from "../ask";

const fields = {
  host: z.string().min(1),
  port: z.number().int().default(22),
  user: z.string().min(1),
  hostKey: hostKeyField,
  /** Folder on the server, relative to the home folder of the user. */
  path: z.string().regex(/^[\w./-]+$/, "may contain letters, digits and . _ - /").default("quarterdeck"),
  /** caddy: a second container answers on ports 80 and 443 and gets the certificate. own: your web server passes requests on. */
  https: z.enum(["caddy", "own"]).default("caddy"),
  /** With https: own, the address your web server passes requests on to. */
  listen: z.string().regex(/^[\w.:[\]]+:\d+$/, "must look like 127.0.0.1:8080").default("127.0.0.1:8080"),
};

/** Values go through YAML, not a shell or an env file, so every character arrives as it is. */
const literal = (env: Record<string, string>) => Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v.replace(/\$/g, "$$$$")]));

export function composeFile(image: string, env: Record<string, string>, url: string, https: "caddy" | "own", listen: string, reviews?: { group: string; workDir: string }): string {
  return `# Written by Quarterdeck; the next deployment overwrites it. Contains passwords and keys.\n# Additions of your own go into compose.override.yaml next to it.\n${stringify(
    {
      name: "quarterdeck",
      services: {
        quarterdeck: {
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
            command: ["caddy", "reverse-proxy", "--from", new URL(url).host, "--to", "quarterdeck:8080"],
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
  label: "A server of your own with Docker, over SSH (rented, at home, or a virtual machine at any cloud)",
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
    const runner = image.replace(/quarterdeck:([^:]+)$/, "quarterdeck-runner:$1");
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
      if (token) await step(`Signing in to ${registry}`, `docker login ${registry} -u quarterdeck --password-stdin`, token);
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
      const before = await exec(client, `${compose} images -q quarterdeck`).catch(() => "");
      await step("Starting", `${compose} up -d --remove-orphans`);
      out(`Server: ${image} started in ${spec.path}.`);

      let last = "";
      for (let i = 0; i < 20; i++) {
        await wait(3_000);
        last = await exec(client, `${compose} exec -T quarterdeck node -e '${ASK_META}'`).catch((err: Error) => err.message);
        let meta: { version?: string; setupMode?: boolean } = {};
        try {
          meta = JSON.parse(last) as typeof meta;
        } catch {
          continue; // still starting
        }
        if (meta.version === release.version && !meta.setupMode) {
          const now = await exec(client, `${compose} images -q quarterdeck`).catch(() => "");
          if (/^[0-9a-f]{12,}$/.test(before) && before !== now) await exec(client, `docker image rm ${before}`).catch(() => {}); // only the version it replaced
          const lookup = spec.https === "caddy" ? `Point the address ${new URL(spec.url).hostname} to this server (A or AAAA record) and open ports 80 and 443; the certificate then comes by itself.` : `Your web server has to pass ${spec.url} on to ${spec.listen}.`;
          return { seen: true, notes: [lookup] };
        }
        last = meta.setupMode ? "it is not fully configured" : `it answers as version ${meta.version}`;
      }
      const logs = await exec(client, `${compose} logs --no-color --tail 30 quarterdeck`).catch(() => "");
      throw new DeployError(`The new backend does not work: ${last}\n${logs}\nThe web app was left as it is. To go back, enter the earlier version.`);
    } finally {
      client.end();
    }
  },

  async ask(ctx) {
    const { fields: f, secrets } = await askSshServer(ctx, "BACKEND", checkDocker);
    const { prompt } = ctx;
    const https = await prompt.choose("Who answers on the web address of the backend and has the certificate?", [
      { value: "caddy", label: "Quarterdeck brings a small web server along (Caddy) that gets the certificate itself; ports 80 and 443 are free" },
      { value: "own", label: "A web server that runs there already (nginx, Traefik, Apache, ...) passes requests on" },
    ]);
    const listen = https === "own" ? await prompt.ask("Local address it passes requests on to", "127.0.0.1:8080") : undefined;
    return { fields: { ...f, https, ...(listen && listen !== "127.0.0.1:8080" && { listen }) }, secrets };
  },
});

async function checkDocker({ prompt, ssh }: AskContext, login: SshLogin) {
  try {
    prompt.out(`Docker compose there: ${await ssh.run(login, "docker compose version --short && docker info --format '{{.ServerVersion}}' >/dev/null")}`);
  } catch (err) {
    throw new DeployError(`Signing in works, Docker does not: ${(err as Error).message}\nInstall Docker with the compose plugin and allow the user to use it (group docker).`);
  }
}

