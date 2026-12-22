import { spawn } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readSync, statSync, unlinkSync, writeSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import ssh2 from "ssh2";

const { Server, utils } = ssh2;
const { STATUS_CODE, OPEN_MODE } = utils.sftp;

/** A small SSH server over a real folder, enough for what a deployment does: SFTP, and commands run by sh in that folder. */
export async function sftpServer(root: string, user: string, password: string, keyboardOnly = false) {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs1", format: "pem" }, publicKeyEncoding: { type: "pkcs1", format: "pem" } });
  const parsed = utils.parseKey(privateKey);
  if (parsed instanceof Error) throw parsed;
  const hostKey = `SHA256:${createHash("sha256").update(parsed.getPublicSSH()).digest("base64").replace(/=+$/, "")}`;
  const log: string[] = [];
  const passwords: string[] = [];
  const server = new Server({ hostKeys: [privateKey] }, (client) => {
    client.on("error", () => {});
    client.on("authentication", (ctx) => {
      if (ctx.method === "password" && !keyboardOnly) {
        passwords.push(ctx.password);
        return ctx.username === user && ctx.password === password ? ctx.accept() : ctx.reject(["password"]);
      }
      if (ctx.method === "keyboard-interactive" && keyboardOnly) {
        return ctx.prompt([{ prompt: "Password:", echo: false }], (answers) => (answers[0] === password ? ctx.accept() : ctx.reject()));
      }
      ctx.reject([keyboardOnly ? "keyboard-interactive" : "password"]);
    });
    client.on("ready", () =>
      client.on("session", (accept) =>
        accept().on("exec", (acceptExec, _reject, info) => {
          const stream = acceptExec();
          log.push(info.command);
          const child = spawn("sh", ["-c", info.command], { cwd: root, env: { ...process.env, HOME: root, PATH: `${root}/bin:${process.env.PATH}` } });
          stream.pipe(child.stdin);
          child.stdin.on("error", () => {});
          child.stdout.on("data", (d) => stream.write(d));
          child.stderr.on("data", (d) => stream.stderr.write(d));
          child.on("close", (code) => (stream.exit(code ?? 1), stream.end()));
        }).on("sftp", (acceptSftp) => {
          const s = acceptSftp();
          const open = new Map<number, { fd?: number; dir?: string; read?: boolean }>();
          let next = 0;
          const handle = (v: { fd?: number; dir?: string }) => {
            const h = Buffer.alloc(4);
            h.writeUInt32BE(next);
            open.set(next++, v);
            return h;
          };
          const at = (h: Buffer) => open.get(h.readUInt32BE(0))!;
          const real = (p: string) => join(root, p);
          const attrs = (st: { mode: number; size: number }) => ({ mode: st.mode, size: st.size, uid: 0, gid: 0, atime: 0, mtime: 0 });
          const guard = (id: number, run: () => void) => {
            try {
              run();
            } catch (err) {
              s.status(id, (err as { code?: string }).code === "ENOENT" ? STATUS_CODE.NO_SUCH_FILE : STATUS_CODE.FAILURE);
            }
          };
          s.on("OPEN", (id, path, flags) =>
            guard(id, () => {
              const write = !!(flags & OPEN_MODE.WRITE);
              if (write) log.push(`write ${path}`);
              s.handle(id, handle({ fd: openSync(real(path), write ? "w" : "r") }));
            }),
          );
          s.on("READ", (id, h, offset, length) => {
            const buf = Buffer.alloc(length);
            const n = readSync(at(h).fd!, buf, 0, length, offset);
            n ? s.data(id, buf.subarray(0, n)) : s.status(id, STATUS_CODE.EOF);
          });
          s.on("WRITE", (id, h, offset, data) => guard(id, () => (writeSync(at(h).fd!, data, 0, data.length, offset), s.status(id, STATUS_CODE.OK))));
          s.on("FSTAT", (id, h) => s.attrs(id, attrs(fstatSync(at(h).fd!))));
          s.on("FSETSTAT", (id) => s.status(id, STATUS_CODE.OK));
          s.on("STAT", (id, path) => guard(id, () => s.attrs(id, attrs(statSync(real(path))))));
          s.on("CLOSE", (id, h) => {
            const o = at(h);
            if (o.fd !== undefined) closeSync(o.fd);
            s.status(id, STATUS_CODE.OK);
          });
          s.on("OPENDIR", (id, path) => (existsSync(real(path)) ? s.handle(id, handle({ dir: real(path) })) : s.status(id, STATUS_CODE.NO_SUCH_FILE)));
          s.on("READDIR", (id, h) => {
            const o = at(h);
            if (o.read) return s.status(id, STATUS_CODE.EOF);
            o.read = true;
            s.name(id, [".", "..", ...readdirSync(o.dir!)].map((filename) => ({ filename, longname: filename, attrs: attrs({ mode: 0, size: 0 }) })));
          });
          s.on("MKDIR", (id, path) => guard(id, () => (mkdirSync(real(path)), s.status(id, STATUS_CODE.OK))));
          s.on("REMOVE", (id, path) => guard(id, () => (log.push(`remove ${path}`), unlinkSync(real(path)), s.status(id, STATUS_CODE.OK))));
          s.on("REALPATH", (id, path) => s.name(id, [{ filename: path, longname: path, attrs: attrs({ mode: 0, size: 0 }) }]));
        }),
      ),
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { port: (server.address() as AddressInfo).port, hostKey, log, passwords, close: () => new Promise<void>((r) => server.close(() => r())) };
}
