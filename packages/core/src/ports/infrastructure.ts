// SPDX-License-Identifier: AGPL-3.0-only

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

/** Symmetric encryption for tokens stored in the database. */
export interface Crypto {
  encrypt(plaintext: string): EncryptedValue;
  decrypt(value: EncryptedValue): string;
}

export interface EncryptedValue {
  ciphertext: string; // base64
  nonce: string; // base64
  keyVersion: number;
}

export interface JobQueue {
  enqueue<T>(queue: string, payload: T, options?: { runAt?: Date; dedupKey?: string }): Promise<void>;
  process<T>(queue: string, handler: (payload: T) => Promise<void>): void;
  close(): Promise<void>;
}

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<{ id: string }>;
}

/** Reads the title and description of a web page for bookmarks. Errors carry safe, short messages. */
export interface PageFetcher {
  fetchMetadata(url: string): Promise<{ title: string | null; description: string | null }>;
}

export interface FileStore {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}

export interface Logger {
  debug(obj: object | string, msg?: string): void;
  info(obj: object | string, msg?: string): void;
  warn(obj: object | string, msg?: string): void;
  error(obj: object | string, msg?: string): void;
}

/** Password hashing (Argon2id in the reference backend). */
export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
}
