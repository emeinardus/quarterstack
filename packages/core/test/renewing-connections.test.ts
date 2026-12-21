import { describe, expect, it } from "vitest";
import { AesGcmCrypto, RenewingGitHubConnections, type GitHubConnection, type GitHubConnectionRepository, type RenewedToken } from "../src";

const crypto = new AesGcmCrypto(Buffer.alloc(32, 1).toString("base64"));
const now = new Date("2026-05-01T12:00:00Z");
const connection = (minutesLeft: number): GitHubConnection => ({
  id: "c1" as never,
  userId: "u1" as never,
  githubUserId: "42",
  login: "ana",
  scopes: "",
  token: crypto.encrypt("old access"),
  refreshToken: crypto.encrypt("old refresh"),
  expiresAt: new Date(now.getTime() + minutesLeft * 60_000),
  createdAt: now,
  updatedAt: now,
});

function setup(minutesLeft: number, refresh?: () => Promise<RenewedToken>) {
  let stored = connection(minutesLeft);
  const used: string[] = [];
  const inner: GitHubConnectionRepository = {
    list: async () => [stored],
    findById: async () => stored,
    findByGitHubUser: async () => stored,
    save: async (c) => void (stored = c),
    delete: async () => {},
  };
  const refresher = {
    refresh: async (token: string) => {
      used.push(token);
      return refresh ? refresh() : { accessToken: "new access", refreshToken: "new refresh", expiresInSeconds: 28_800 };
    },
  };
  const repo = new RenewingGitHubConnections(inner, refresher, crypto, { now: () => now });
  return { repo, used, stored: () => stored };
}

describe("renewing GitHub tokens", () => {
  it("leaves a token with time left alone", async () => {
    const { repo, used } = setup(60);
    await repo.findById("u1" as never, "c1" as never);
    expect(used).toEqual([]);
  });

  it("renews one that is about to run out, once even when asked at the same time", async () => {
    const { repo, used, stored } = setup(1);
    const [a, b] = await Promise.all([repo.findById("u1" as never, "c1" as never), repo.list("u1" as never)]);
    expect(used).toEqual(["old refresh"]);
    expect(crypto.decrypt(a!.token)).toBe("new access");
    expect(crypto.decrypt(b[0]!.token)).toBe("new access");
    expect(crypto.decrypt(stored().refreshToken!)).toBe("new refresh");
    expect(stored().expiresAt).toEqual(new Date(now.getTime() + 28_800_000));
  });

  it("keeps the stored connection when GitHub refuses", async () => {
    const { repo, stored } = setup(-5, async () => {
      throw new Error("bad_refresh_token");
    });
    const c = await repo.findById("u1" as never, "c1" as never);
    expect(c).toEqual(stored());
    expect(crypto.decrypt(c!.token)).toBe("old access");
  });
});
