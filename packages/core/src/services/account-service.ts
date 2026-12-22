// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from "node:crypto";
import type { UserId } from "../domain/ids";
import type { SessionId } from "../domain/session";
import type { User } from "../domain/user";
import { DomainError, invalid } from "../errors";
import type { Clock, PasswordHasher } from "../ports/infrastructure";
import type { ApiTokenRepository, IdentityRepository, PasswordResetRepository, SessionRepository, UserRepository } from "../ports/repositories";
import type { PushSubscriptionRepository } from "../ports/push";
import { hashToken, MIN_PASSWORD, toPublicUser, type PublicUser } from "./auth-service";

export const RESET_MINUTES = 30;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface Profile extends PublicUser {
  language: "en" | "de" | null;
  /** False for accounts that only sign in through an external provider. */
  hasPassword: boolean;
}

export interface ProfileChange {
  name?: string;
  email?: string;
  timezone?: string;
  language?: "en" | "de" | null;
  /** Needed to change the e-mail address. */
  currentPassword?: string;
}

/** Everything besides sessions that lets somebody back into an account or tells them about it. */
export interface OtherAccess {
  tokens: Pick<ApiTokenRepository, "deleteForUser">;
  identities: Pick<IdentityRepository, "deleteForUser">;
  push: Pick<PushSubscriptionRepository, "listForUser" | "deleteById">;
}

const hasPassword = (u: User) => !u.passwordHash.startsWith("!");
const toProfile = (u: User): Profile => ({ ...toPublicUser(u), language: u.language ?? null, hasPassword: hasPassword(u) });

function assertTimezone(zone: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
  } catch {
    throw invalid("timezone", "unknown time zone");
  }
}

function assertPassword(password: string) {
  if (password.length < MIN_PASSWORD) throw invalid("password", `password must be at least ${MIN_PASSWORD} characters`);
}

/** What people do with their own account: profile, password, forgotten password, deletion. */
export class AccountService {
  constructor(
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly resets: PasswordResetRepository,
    private readonly hasher: PasswordHasher,
    private readonly clock: Clock,
    private readonly options: { localEnabled: boolean },
    private readonly access: OtherAccess,
  ) {}

  private async load(id: UserId): Promise<User> {
    const user = await this.users.findById(id);
    if (!user) throw new DomainError("not_found", "account not found");
    return user;
  }

  private async assertCurrent(user: User, password: string | undefined) {
    const ok = !!password && (await this.hasher.verify(user.passwordHash, password).catch(() => false));
    if (!ok) throw invalid("currentPassword", "the current password is wrong");
  }

  /** The password again, before something that matters. The session then counts as confirmed for a while. */
  async confirm(id: UserId, session: SessionId, password: string): Promise<void> {
    const user = await this.load(id);
    if (!hasPassword(user)) throw new DomainError("conflict", "this account has no password; sign out and in again to confirm that it is you");
    await this.assertCurrent(user, password);
    await this.sessions.confirm(id, session, this.clock.now());
  }

  async profile(id: UserId): Promise<Profile> {
    return toProfile(await this.load(id));
  }

  async update(id: UserId, change: ProfileChange): Promise<Profile> {
    const user = await this.load(id);
    const next: User = { ...user, updatedAt: this.clock.now() };
    if (change.name !== undefined) {
      next.name = change.name.trim();
      if (!next.name || next.name.length > 80) throw invalid("name", "name must be 1 to 80 characters");
    }
    if (change.timezone !== undefined) {
      assertTimezone(change.timezone);
      next.timezone = change.timezone;
      next.timezoneConfirmed = true;
    }
    if (change.language !== undefined) next.language = change.language;
    const email = change.email?.trim().toLowerCase();
    if (email !== undefined && email !== user.email) {
      if (!EMAIL.test(email)) throw invalid("email", "a valid e-mail address is required");
      // Without a password nothing proves who is asking, and the address decides who gets reset links.
      if (!hasPassword(user)) throw new DomainError("forbidden", "the e-mail address of this account comes from your sign-in provider");
      await this.assertCurrent(user, change.currentPassword);
      if (await this.users.findByEmail(email)) throw new DomainError("conflict", "an account with this e-mail already exists");
      next.email = email;
      next.emailVerifiedAt = null;
      await this.resets.deleteForUser(id);
    }
    await this.users.save(next);
    return toProfile(next);
  }

  /** Changes the password, ends every other session and revokes all access tokens. */
  async changePassword(id: UserId, current: string, password: string, keepSession?: SessionId): Promise<void> {
    const user = await this.load(id);
    if (!this.options.localEnabled) throw new DomainError("forbidden", "e-mail and password sign-in is disabled on this instance");
    if (!hasPassword(user)) throw new DomainError("conflict", "this account has no password yet; use \"forgot password\" to set one");
    await this.assertCurrent(user, current);
    assertPassword(password);
    await this.users.save({ ...user, passwordHash: await this.hasher.hash(password), updatedAt: this.clock.now() });
    await this.sessions.deleteForUser(id, keepSession);
    await this.access.tokens.deleteForUser(id);
    await this.resets.deleteForUser(id);
  }

  /** A one-time token for this address, or null when there is no such account. Callers must answer the same either way. */
  async createReset(email: string): Promise<{ user: User; token: string } | null> {
    if (!this.options.localEnabled) return null;
    const user = await this.users.findByEmail(email.trim().toLowerCase());
    if (!user) return null;
    const token = randomBytes(32).toString("base64url");
    await this.resets.deleteForUser(user.id);
    await this.resets.create({ tokenHash: hashToken(token), userId: user.id, expiresAt: new Date(this.clock.now().getTime() + RESET_MINUTES * 60_000) });
    return { user, token };
  }

  /**
   * Sets a new password with a one-time link, signs out everywhere and revokes access tokens. The link went to the address,
   * so it is confirmed now. If it was not before, somebody else may have made the account: their other ways in go as well.
   */
  async reset(token: string, password: string): Promise<void> {
    if (!this.options.localEnabled) throw new DomainError("forbidden", "e-mail and password sign-in is disabled on this instance");
    assertPassword(password); // before the link is used up
    const entry = await this.resets.take(hashToken(token));
    if (!entry || entry.expiresAt.getTime() <= this.clock.now().getTime()) throw invalid("token", "this link is invalid or has expired; request a new one");
    const user = await this.load(entry.userId);
    const now = this.clock.now();
    await this.users.save({ ...user, passwordHash: await this.hasher.hash(password), emailVerifiedAt: user.emailVerifiedAt ?? now, updatedAt: now });
    await this.sessions.deleteForUser(user.id);
    await this.access.tokens.deleteForUser(user.id);
    if (!user.emailVerifiedAt) {
      await this.access.identities.deleteForUser(user.id);
      for (const s of await this.access.push.listForUser(user.id)) await this.access.push.deleteById(s.id);
    }
  }

  async delete(id: UserId, confirm: { email: string; password?: string }): Promise<void> {
    const user = await this.load(id);
    if (confirm.email.trim().toLowerCase() !== user.email) throw invalid("email", "type your e-mail address to confirm");
    if (hasPassword(user)) await this.assertCurrent(user, confirm.password);
    // Otherwise nobody could manage the instance, or the next visitor could claim it.
    if (user.role === "admin" && (await this.users.countAdmins()) <= 1) throw new DomainError("conflict", "you are the only administrator of this instance");
    await this.users.delete(id);
  }
}
