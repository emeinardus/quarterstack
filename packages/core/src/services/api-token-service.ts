// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from "node:crypto";
import { API_TOKEN_SCOPES, type ApiToken, type ApiTokenScope } from "../domain/api-token";
import { ulid, type ApiTokenId, type UserId } from "../domain/ids";
import { DomainError, invalid, notFound } from "../errors";
import type { Clock } from "../ports/infrastructure";
import type { ApiTokenRepository, UserRepository } from "../ports/repositories";
import { hashToken, toPublicUser, type PublicUser } from "./auth-service";
import { text } from "./validation";

export const API_TOKEN_PREFIX = "qs_pat_";
export const MAX_API_TOKENS = 20;
/** The time of last use is written at most this often, so that reading does not mean writing. */
const TOUCH_MS = 10 * 60_000;

export type PublicApiToken = Omit<ApiToken, "tokenHash" | "ownerId">;

const toPublic = ({ tokenHash: _h, ownerId: _o, ...rest }: ApiToken): PublicApiToken => rest;

export class ApiTokenService {
  constructor(
    private readonly tokens: ApiTokenRepository,
    private readonly users: UserRepository,
    private readonly clock: Clock,
  ) {}

  /** Makes a token. The returned `token` is the only time it can be read. */
  async create(owner: UserId, input: { name: string; scope: ApiTokenScope; expiresInDays?: number | null }): Promise<{ token: string; meta: PublicApiToken }> {
    const name = input.name.trim();
    text("name", name, 80, true);
    if (!API_TOKEN_SCOPES.includes(input.scope)) throw invalid("scope", `scope must be one of ${API_TOKEN_SCOPES.join(", ")}`);
    const days = input.expiresInDays ?? null;
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3650)) throw invalid("expiresInDays", "must be a whole number of days from 1 to 3650");
    if ((await this.tokens.listForUser(owner)).length >= MAX_API_TOKENS) throw new DomainError("conflict", `at most ${MAX_API_TOKENS} tokens; delete one first`);
    const now = this.clock.now();
    const token = `${API_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
    const row: ApiToken = {
      id: ulid(now.getTime()) as ApiTokenId,
      ownerId: owner,
      name,
      scope: input.scope,
      prefix: token.slice(0, API_TOKEN_PREFIX.length + 6),
      tokenHash: hashToken(token),
      createdAt: now,
      lastUsedAt: null,
      expiresAt: days === null ? null : new Date(now.getTime() + days * 86_400_000),
    };
    await this.tokens.insert(row);
    return { token, meta: toPublic(row) };
  }

  async list(owner: UserId): Promise<PublicApiToken[]> {
    return (await this.tokens.listForUser(owner)).map(toPublic);
  }

  async revoke(owner: UserId, id: ApiTokenId): Promise<void> {
    if (!(await this.tokens.listForUser(owner)).some((t) => t.id === id)) throw notFound("token");
    await this.tokens.delete(owner, id);
  }

  /** Who a bearer token belongs to, or null when it is unknown, expired or not a token of this kind. */
  async authenticate(bearer: string): Promise<{ user: PublicUser; token: PublicApiToken } | null> {
    if (!bearer.startsWith(API_TOKEN_PREFIX) || bearer.length > 200) return null;
    const row = await this.tokens.findByHash(hashToken(bearer));
    if (!row) return null;
    const now = this.clock.now();
    if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return null;
    const user = await this.users.findById(row.ownerId);
    if (!user) return null;
    if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > TOUCH_MS) await this.tokens.touch(row.id, now);
    return { user: toPublicUser(user), token: toPublic(row) };
  }
}
