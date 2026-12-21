import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { deviceLabel, endpointFingerprint, keyBytes } from "../src/push";

describe("web push helpers", () => {
  it("converts a VAPID key from base64url to bytes", () => {
    const raw = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 250)]);
    const bytes = keyBytes(raw.toString("base64url"));
    expect(bytes.length).toBe(65);
    expect(Buffer.from(bytes).equals(raw)).toBe(true);
  });

  it("fingerprints an endpoint like the server does", async () => {
    const e = "https://fcm.googleapis.com/fcm/send/abc";
    expect(await endpointFingerprint(e)).toBe(createHash("sha256").update(e).digest("hex").slice(0, 16));
  });

  it("names the browser and the system", () => {
    expect(deviceLabel("Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0")).toBe("Firefox auf Linux");
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36 Edg/130")).toBe("Edge auf Windows");
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")).toBe("Safari auf iOS");
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36")).toBe("Chrome auf Android");
    expect(deviceLabel("")).toBe("Browser");
  });
});
