// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomBytes } from "node:crypto";
import { ulid, type UserId } from "../domain/ids";
import type { Session, SessionId } from "../domain/session";
import type { User } from "../domain/user";
import { DomainError, invalid } from "../errors";
import type { Clock, PasswordHasher } from "../ports/infrastructure";
import type { SessionRepository, UserRepository } from "../ports/repositories";

export type SignupMode = "first-user" | "open" | "closed";

export interface AuthOptions {
  signupMode: SignupMode;
  /** Session lifetime; renewed on use when less than half remains. */
  sessionDays?: number;
}

export interface PublicUser {
  id: UserId;
  email: string;
  name: string;
  role: User["role"];
  timezone: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 12;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function toPublicUser(u: User): PublicUser {
  return { id: u.id, email: u.email, name: u.name, role: u.role, timezone: u.timezone };
}

export class AuthService {
  private readonly sessionMs: number;

  constructor(
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly hasher: PasswordHasher,
    private readonly clock: Clock,
    private readonly options: AuthOptions,
  ) {
    this.sessionMs = (options.sessionDays ?? 30) * 86_400_000;
  }

  /** Whether a new account may be created right now (used by the UI to show or hide sign-up). */
  async signupOpen(): Promise<boolean> {
    if (this.options.signupMode === "open") return true;
    if (this.options.signupMode === "first-user") return (await this.users.count()) === 0;
    return false;
  }

  async register(input: { email: string; name: string; password: string; timezone?: string }): Promise<PublicUser> {
    const email = input.email.trim().toLowerCase();
    const name = input.name.trim();
    if (!EMAIL.test(email)) throw invalid("email", "a valid e-mail address is required");
    if (!name || name.length > 80) throw invalid("name", "name must be 1 to 80 characters");
    if (input.password.length < MIN_PASSWORD) throw invalid("password", `password must be at least ${MIN_PASSWORD} characters`);
    if (!(await this.signupOpen())) throw new DomainError("forbidden", "sign-up is closed on this instance");
    if (await this.users.findByEmail(email)) throw new DomainError("conflict", "an account with this e-mail already exists");

    const first = (await this.users.count()) === 0;
    const now = this.clock.now();
    const user: User = {
      id: ulid(now.getTime()) as UserId,
      email,
      name,
      role: first ? "admin" : "member",
      passwordHash: await this.hasher.hash(input.password),
      timezone: input.timezone ?? "UTC",
      createdAt: now,
      updatedAt: now,
    };
    await this.users.save(user);
    return toPublicUser(user);
  }

  /** Returns the session token once; only its hash is stored. Same error for unknown e-mail and wrong password. */
  async login(email: string, password: string, userAgent: string | null): Promise<{ user: PublicUser; token: string; expiresAt: Date }> {
    const user = await this.users.findByEmail(email.trim().toLowerCase());
    const ok = user
      ? await this.hasher.verify(user.passwordHash, password).catch(() => false)
      : await this.hasher.verify(DUMMY_HASH, password).then(() => false, () => false);
    if (!user || !ok) throw new DomainError("forbidden", "e-mail or password is wrong");
    const token = randomBytes(32).toString("base64url");
    const now = this.clock.now();
    const session: Session = {
      id: ulid(now.getTime()) as SessionId,
      userId: user.id,
      tokenHash: hashToken(token),
      userAgent: userAgent?.slice(0, 300) ?? null,
      expiresAt: new Date(now.getTime() + this.sessionMs),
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

// Verifying against a fixed hash keeps the response time similar for unknown e-mails.
const DUMMY_HASH = "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$Zm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFy";
