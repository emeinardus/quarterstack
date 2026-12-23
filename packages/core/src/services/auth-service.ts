// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ulid, type UserId } from "../domain/ids";
import type { ExternalIdentity, LinkedIdentity } from "../domain/identity";
import type { Session, SessionId } from "../domain/session";
import type { User } from "../domain/user";
import { DomainError, invalid } from "../errors";
import type { Clock, PasswordHasher } from "../ports/infrastructure";
import type { IdentityRepository, SessionRepository, UserRepository } from "../ports/repositories";

export type SignupMode = "first-user" | "open" | "closed";

export interface AuthOptions {
  signupMode: SignupMode;
  /** What the first account needs, see `firstAccountCode`. */
  firstAccountCode: string;
  /** Whether e-mail and password sign-in is enabled (AUTH_METHODS contains "local"). */
  localEnabled?: boolean;
  /** Session lifetime; renewed on use when less than half remains. */
  sessionDays?: number;
}

export interface PublicUser {
  id: UserId;
  email: string;
  name: string;
  role: User["role"];
  timezone: string;
  timezoneConfirmed: boolean;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD = 12;

const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * The code the very first account needs (it becomes admin), so that nobody who happens to open a fresh instance can take
 * it. Derived from the session secret: every server process knows the same one and nothing has to be stored.
 */
export function firstAccountCode(sessionSecret: string): string {
  const bytes = createHmac("sha256", sessionSecret).update("quarterstack:first-account").digest();
  const letters = [...bytes.subarray(0, 12)].map((b) => CODE_LETTERS[b % CODE_LETTERS.length]).join("");
  return `${letters.slice(0, 4)}-${letters.slice(4, 8)}-${letters.slice(8)}`;
}

const plainCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function toPublicUser(u: User): PublicUser {
  return { id: u.id, email: u.email, name: u.name, role: u.role, timezone: u.timezone, timezoneConfirmed: u.timezoneConfirmed ?? false };
}

export class AuthService {
  private readonly sessionMs: number;

  constructor(
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly hasher: PasswordHasher,
    private readonly clock: Clock,
    private readonly options: AuthOptions,
    private readonly identities?: IdentityRepository,
  ) {
    this.sessionMs = (options.sessionDays ?? 30) * 86_400_000;
  }

  /** Whether a new account may be created right now (used by the UI to show or hide sign-up). */
  async signupOpen(): Promise<boolean> {
    if (this.options.signupMode === "open") return true;
    if (this.options.signupMode === "first-user") return (await this.users.count()) === 0;
    return false;
  }

  /** True while the instance has no account and one may be created: that one needs the setup code. */
  async firstAccount(): Promise<boolean> {
    return this.options.signupMode !== "closed" && (await this.users.count()) === 0;
  }

  isFirstAccountCode(code: string | undefined): boolean {
    const given = Buffer.from(plainCode(code ?? ""));
    const expected = Buffer.from(plainCode(this.options.firstAccountCode));
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  private assertLocal() {
    if (this.options.localEnabled === false) throw new DomainError("forbidden", "e-mail and password sign-in is disabled on this instance");
  }

  async register(input: { email: string; name: string; password: string; timezone?: string; setupCode?: string }): Promise<PublicUser> {
    this.assertLocal();
    const email = input.email.trim().toLowerCase();
    const name = input.name.trim();
    if (!EMAIL.test(email)) throw invalid("email", "a valid e-mail address is required");
    if (!name || name.length > 80) throw invalid("name", "name must be 1 to 80 characters");
    if (input.password.length < MIN_PASSWORD) throw invalid("password", `password must be at least ${MIN_PASSWORD} characters`);
    if (!(await this.signupOpen())) throw new DomainError("forbidden", "sign-up is closed on this instance");
    const first = await this.firstAccount();
    if (first && !this.isFirstAccountCode(input.setupCode)) throw new DomainError("forbidden", WRONG_CODE);
    if (await this.users.findByEmail(email)) throw new DomainError("conflict", "an account with this e-mail already exists");

    const now = this.clock.now();
    const user: User = {
      id: ulid(now.getTime()) as UserId,
      email,
      name,
      role: first ? "admin" : "member",
      passwordHash: await this.hasher.hash(input.password),
      timezone: input.timezone ?? "UTC",
      emailVerifiedAt: first ? now : null, // whoever has the setup code runs the instance and vouches for the address
      createdAt: now,
      updatedAt: now,
    };
    await this.create(user, first);
    return toPublicUser(user);
  }

  private async create(user: User, first: boolean) {
    if (!first) return this.users.save(user);
    if (!(await this.users.saveFirst(user))) throw new DomainError("conflict", "somebody else created the first account at the same moment");
  }

  /** Returns the session token once; only its hash is stored. Same error for unknown e-mail and wrong password. */
  async login(email: string, password: string, userAgent: string | null): Promise<{ user: PublicUser; token: string; expiresAt: Date }> {
    this.assertLocal();
    const user = await this.users.findByEmail(email.trim().toLowerCase());
    const ok = user
      ? await this.hasher.verify(user.passwordHash, password).catch(() => false)
      : await this.hasher.verify(DUMMY_HASH, password).then(() => false, () => false);
    if (!user || !ok) throw new DomainError("forbidden", "e-mail or password is wrong");
    return this.createSession(user, userAgent);
  }

  /**
   * Sign-in through an external provider. Order: known identity → link to an account with the same
   * verified e-mail → create a new account if sign-up is open. Otherwise the sign-in is refused. Both sides have to be
   * verified: else somebody could register another person's address first and wait for them to sign in.
   * `mayBeFirst`: the person gave the setup code before going to the provider.
   */
  async loginWithIdentity(identity: ExternalIdentity, userAgent: string | null, mayBeFirst = false): Promise<{ user: PublicUser; token: string; expiresAt: Date; created: boolean }> {
    if (!this.identities) throw new Error("no identity repository configured");
    const known = await this.identities.find(identity.provider, identity.subject);
    if (known) {
      const user = await this.users.findById(known.userId);
      if (user) return { ...(await this.createSession(user, userAgent)), created: false };
    }
    const email = identity.email?.trim().toLowerCase() ?? null;
    let user = email && identity.emailVerified ? await this.users.findByEmail(email) : null;
    if (user && !user.emailVerifiedAt) throw new DomainError("conflict", "an account with this e-mail exists, but nobody confirmed the address yet; use \"forgot password\" once to confirm it, then sign in this way again");
    let created = false;
    if (!user) {
      if (!email || !EMAIL.test(email)) throw new DomainError("forbidden", "the provider did not return an e-mail address");
      if (!(await this.signupOpen())) throw new DomainError("forbidden", "no account for this sign-in and sign-up is closed");
      if (await this.users.findByEmail(email)) throw new DomainError("conflict", "an account with this e-mail exists, but the provider did not verify the e-mail");
      const first = await this.firstAccount();
      if (first && !mayBeFirst) throw new DomainError("forbidden", WRONG_CODE);
      const now = this.clock.now();
      user = {
        id: ulid(now.getTime()) as UserId,
        email,
        name: (identity.name ?? email.split("@")[0] ?? "user").slice(0, 80),
        role: first ? "admin" : "member",
        passwordHash: "!external", // no password; can never match a hash
        timezone: "UTC",
        emailVerifiedAt: identity.emailVerified ? now : null,
        createdAt: now,
        updatedAt: now,
      };
      await this.create(user, first);
      created = true;
    }
    const link: LinkedIdentity = { id: ulid(), userId: user.id, provider: identity.provider, subject: identity.subject, email, createdAt: this.clock.now() };
    await this.identities.save(link);
    return { ...(await this.createSession(user, userAgent)), created };
  }

  private async createSession(user: User, userAgent: string | null): Promise<{ user: PublicUser; token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString("base64url");
    const now = this.clock.now();
    const session: Session = {
      id: ulid(now.getTime()) as SessionId,
      userId: user.id,
      tokenHash: hashToken(token),
      userAgent: userAgent?.slice(0, 300) ?? null,
      expiresAt: new Date(now.getTime() + this.sessionMs),
      confirmedAt: now,
      createdAt: now,
    };
    await this.sessions.create(session);
    return { user: toPublicUser(user), token, expiresAt: session.expiresAt };
  }

  async authenticate(token: string | undefined): Promise<{ user: PublicUser; session: Session } | null> {
    if (!token) return null;
    const session = await this.sessions.findByTokenHash(hashToken(token));
    if (!session) return null;
    if (session.expiresAt.getTime() <= this.clock.now().getTime()) {
      await this.sessions.deleteByTokenHash(session.tokenHash);
      return null;
    }
    const user = await this.users.findById(session.userId);
    return user ? { user: toPublicUser(user), session } : null;
  }

  async logout(token: string | undefined): Promise<void> {
    if (token) await this.sessions.deleteByTokenHash(hashToken(token));
  }

  listSessions(userId: UserId): Promise<Session[]> {
    return this.sessions.listForUser(userId);
  }

  revokeSession(userId: UserId, id: SessionId): Promise<void> {
    return this.sessions.delete(userId, id);
  }
}

const WRONG_CODE = "the first account needs the setup code; it is in the server's log (or run `qs user first-code`)";

// Verifying against a fixed hash keeps the response time similar for unknown e-mails.
const DUMMY_HASH = "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$Zm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFy";
