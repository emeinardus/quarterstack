import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isPublicAddress, parseMetadata, WebPageFetcher } from "../src/web/page-fetcher";

describe("which addresses may be fetched", () => {
  it("allows public addresses only", () => {
    for (const ok of ["93.184.216.34", "8.8.8.8", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) expect(isPublicAddress(ok), ok).toBe(true);
    for (const no of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::1", "64:ff9b:1::7f00:1", "::7f00:1", "::ffff:0:127.0.0.1", "2002:7f00:1::", "2002:a9fe:a9fe::", "2001:0:1::1", "fec0::1", "not an ip", ""]) {
      expect(isPublicAddress(no), no).toBe(false);
    }
  });
});

describe("page metadata", () => {
  it("prefers Open Graph, falls back to the plain tags and decodes entities", () => {
    expect(parseMetadata('<html><head><title> Plain  title </title><meta name="description" content="Plain desc"><meta property="og:title" content="OG &amp; title"><meta property="og:description" content="OG desc &#228; &#x1F600;"></head>')).toEqual({ title: "OG & title", description: "OG desc ä 😀" });
    expect(parseMetadata("<head><title>Only\n title</title></head>")).toEqual({ title: "Only title", description: null });
    expect(parseMetadata("<p>nothing</p>")).toEqual({ title: null, description: null });
  });

  it("stays fast on pages made to be slow", () => {
    for (const part of ["<title>", "<title ", "<!--", "<script ", "<script>", "<style>x</style ", "<meta ", '<meta name="', "</title"]) {
      const start = performance.now();
      parseMetadata(part.repeat(Math.ceil(262_144 / part.length)));
      expect(performance.now() - start, part).toBeLessThan(500);
    }
  });

  it("ignores tags in scripts, styles and comments and never keeps markup", () => {
    const html = '<!-- <title>no</title> --><script>var a="<title>nope</title>"</script><title>Real &lt;b&gt;</title><meta name=\'description\' content=\'It\'s\'>';
    expect(parseMetadata(html).title).toBe("Real <b>");
  });
});

describe("fetching", () => {
  let server: Server;
  let base: string;
  beforeAll(async () => {
    server = createServer((req, res) => {
      const send = (status: number, type: string, body: string, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "content-type": type, ...headers });
        res.end(body);
      };
      switch (req.url) {
        case "/page": return send(200, "text/html; charset=utf-8", '<title>Hello</title><meta name="description" content="A page">');
        case "/redirect": return send(302, "text/plain", "", { location: "/page" });
        case "/loop": return send(302, "text/plain", "", { location: "/loop" });
        case "/json": return send(200, "application/json", "{}");
        case "/missing": return send(404, "text/html", "nope");
        case "/big": return send(200, "text/html", `<title>Early</title>${"x".repeat(2_000_000)}`);
        case "/ftp": return send(302, "text/plain", "", { location: "ftp://example.org/file" });
        case "/slow": return; // never answers
        default: return send(404, "text/plain", "");
      }
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }));

  const open = new WebPageFetcher({ allowPrivateHosts: true });

  it("reads title and description, follows redirects, stops at a limit", async () => {
    expect(await open.fetchMetadata(`${base}/page`)).toEqual({ title: "Hello", description: "A page" });
    expect(await open.fetchMetadata(`${base}/redirect`)).toEqual({ title: "Hello", description: "A page" });
    expect((await open.fetchMetadata(`${base}/big`)).title).toBe("Early");
  });

  it("explains failures in safe words", async () => {
    const msg = async (u: string, f = open) => (await f.fetchMetadata(u).catch((e: Error) => e)).toString();
    expect(await msg(`${base}/json`)).toContain("fetch: the address is not a web page");
    expect(await msg(`${base}/missing`)).toContain("status 404");
    expect(await msg(`${base}/loop`)).toContain("too many redirects");
    expect(await msg(`${base}/ftp`)).toContain("only http and https");
    expect(await msg("http://127.0.0.1:1/x")).toContain("fetch: the page could not be reached");
  });

  it("refuses local addresses and unusual ports by default", async () => {
    const closed = new WebPageFetcher();
    await expect(closed.fetchMetadata(`${base}/page`)).rejects.toThrow("private or local network");
    await expect(closed.fetchMetadata("http://example.org:8080/page")).rejects.toThrow("fetch: only the standard web ports are read");
    await expect(closed.fetchMetadata("http://127.0.0.1/page")).rejects.toThrow("fetch: the address points to a private or local network");
    await expect(closed.fetchMetadata("http://2130706433/page")).rejects.toThrow("private or local network"); // 127.0.0.1 written as one number
    await expect(closed.fetchMetadata("http://[::ffff:7f00:1]/page")).rejects.toThrow("private or local network");
    await expect(closed.fetchMetadata("http://localhost/page")).rejects.toThrow(/private or local network/);
    await expect(closed.fetchMetadata("http://[::1]/page")).rejects.toThrow(/private or local network/);
    await expect(closed.fetchMetadata("http://169.254.169.254/latest/meta-data")).rejects.toThrow(/private or local network/);
    await expect(closed.fetchMetadata("http://user:pw@example.org/")).rejects.toThrow("user name or password");
  });
}, 20_000);
