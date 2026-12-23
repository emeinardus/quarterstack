// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { isVapidPrivateKey, isVapidPublicKey } from "./vapid";

const bool = z
  .enum(["true", "false", "1", "0", "on", "off", "yes", "no"])
  .transform((v) => ["true", "1", "on", "yes"].includes(v));

const url = (protocols: string[]) =>
  z.string().refine(
    (v) => {
      try {
        return protocols.includes(new URL(v).protocol.replace(":", ""));
      } catch {
        return false;
      }
    },
    { message: `must be a URL with scheme ${protocols.join(" or ")}` },
  );

const base64Key32 = z.string().refine((v) => Buffer.from(v, "base64").length === 32, {
  message: "must be 32 bytes, base64 encoded",
});

const CIDR = /^(loopback|linklocal|uniquelocal|[0-9a-fA-F.:]+(\/\d{1,3})?)$/;
/**
 * How many proxies stand in front, or which addresses they have. `true` means one: trusting every hop would let a client
 * choose its own address with the X-Forwarded-For header.
 */
const trustProxy = z
  .string()
  .trim()
  .refine((v) => /^(true|false|on|off|yes|no|\d{1,2})$/.test(v) || v.split(",").every((p) => CIDR.test(p.trim())), "must be true, false, the number of proxies, or their addresses separated by commas (10.0.0.0/8, loopback)")
  .transform((v): false | number | string => (["false", "off", "no", "0"].includes(v) ? false : ["true", "on", "yes"].includes(v) ? 1 : /^\d+$/.test(v) ? Number(v) : v.split(",").map((p) => p.trim()).join(",")));

const positiveInt = z.coerce.number().int().positive();

/**
 * Keys the instance needs before it can leave setup mode.
 * GitHub is optional at start: it can be connected later in the settings, and GitHub features stay off until then.
 */
export const REQUIRED_KEYS = ["QS_PUBLIC_URL", "DATABASE_URL", "SESSION_SECRET", "ENCRYPTION_KEY"] as const;

/** Keys whose values are secrets: never logged, never returned by the API. */
export const SECRET_KEYS = new Set([
  "DATABASE_URL",
  "SESSION_SECRET",
  "ENCRYPTION_KEY",
  "ENCRYPTION_KEY_PREVIOUS",
  "GITHUB_CLIENT_SECRET",
  "GITHUB_WEBHOOK_SECRET",
  "GITHUB_APP_PRIVATE_KEY",
  "REDIS_URL",
  "SMTP_URL",
  "MAIL_API_KEY",
  "S3_SECRET_KEY",
  "VAPID_PRIVATE_KEY",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "OIDC_CLIENT_SECRET",
  "CRON_SECRET",
]);

export const AUTH_METHODS = ["local", "oidc", "github"] as const;
export type AuthMethod = (typeof AUTH_METHODS)[number];

export const configSchema = z
  .object({
    // Required (see REQUIRED_KEYS)
    QS_PUBLIC_URL: url(["http", "https"]).transform((v) => v.replace(/\/+$/, "")),
    DATABASE_URL: url(["postgres", "postgresql", "sqlite"]),
    SESSION_SECRET: z.string().min(32, "must be at least 32 characters"),
    ENCRYPTION_KEY: base64Key32,

    // GitHub (optional until connected)
    GITHUB_CLIENT_ID: z.string().optional(),
    GITHUB_CLIENT_SECRET: z.string().optional(),
    GITHUB_WEBHOOK_SECRET: z.string().min(16, "must be at least 16 characters").optional(),
    GITHUB_AUTH_MODE: z.enum(["app", "oauth"]).default("oauth"),
    /** Web and API address of the GitHub to talk to; change both for a GitHub Enterprise Server. */
    GITHUB_URL: url(["http", "https"]).transform((v) => v.replace(/\/+$/, "")).default("https://github.com"),
    GITHUB_API_URL: url(["http", "https"]).transform((v) => v.replace(/\/+$/, "")).default("https://api.github.com"),
    GITHUB_SCOPES: z.string().regex(/^[A-Za-z0-9:_, -]*$/, "scope names separated by spaces or commas").default("repo"),
    GITHUB_APP_ID: z.string().optional(),
    GITHUB_APP_SLUG: z.string().regex(/^[A-Za-z0-9-]+$/, "only letters, digits and hyphens").optional(),
    GITHUB_APP_PRIVATE_KEY: z.string().optional(),

    // Sign-in
    AUTH_METHODS: z
      .string()
      .default("local")
      .transform((v) => [...new Set(v.split(",").map((x) => x.trim()).filter(Boolean))])
      .pipe(z.array(z.enum(AUTH_METHODS)).min(1, "at least one sign-in method is required")),
    OIDC_ISSUER: url(["https", "http"]).optional(),
    OIDC_CLIENT_ID: z.string().optional(),
    OIDC_CLIENT_SECRET: z.string().optional(),
    OIDC_DISPLAY_NAME: z.string().max(40).default("Single Sign-On"),
    OIDC_SCOPES: z.string().default("openid email profile"),

    // Drivers
    QUEUE_DRIVER: z.enum(["database", "redis", "memory"]).default("database"),
    REDIS_URL: url(["redis", "rediss"]).optional(),
    MAIL_DRIVER: z.enum(["log", "smtp", "postmark", "resend"]).default("log"),
    NOTIFICATION_LANGUAGE: z.enum(["de", "en"]).default("en"),
    MAIL_FROM: z.string().default("Quarterstack <quarterstack@localhost>"),
    SMTP_URL: url(["smtp", "smtps"]).optional(),
    MAIL_API_KEY: z.string().optional(),
    STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
    STORAGE_PATH: z.string().default("/data/files"),
    S3_ENDPOINT: z.string().optional(),
    S3_BUCKET: z.string().optional(),
    S3_ACCESS_KEY: z.string().optional(),
    S3_SECRET_KEY: z.string().optional(),
    WEB_PUSH: bool.default("off"),
    VAPID_PUBLIC_KEY: z.string().optional(),
    VAPID_PRIVATE_KEY: z.string().optional(),
    VAPID_SUBJECT: z.string().optional(),
    WEB_PUSH_ENDPOINT_HOSTS: z.string().default("fcm.googleapis.com,updates.push.services.mozilla.com,push.services.mozilla.com,push.apple.com,notify.windows.com"),
    DATABASE_MIGRATE_ON_START: bool.default("true"),

    // Claude reviews
    REVIEW_RUNNER: z.enum(["off", "docker", "local"]).default("off"),
    CLAUDE_CODE_OAUTH_TOKEN: z.string().optional(),
    REVIEW_MODEL: z.string().optional(),
    REVIEW_MAX_TURNS: positiveInt.default(30),
    REVIEW_TIMEOUT_MIN: positiveInt.default(15),
    REVIEW_CONCURRENCY: positiveInt.default(1),
    REVIEW_RUNNER_IMAGE: z.string().default("quarterstack-runner:1"),
    /** Docker network of the review container; empty uses Docker's default network. */
    REVIEW_DOCKER_NETWORK: z.string().optional(),
    /** Where checkouts for reviews are made; needed when Quarterstack itself runs in a container. */
    REVIEW_WORK_DIR: z.string().regex(/^\/[^:]*$/, "must be an absolute path without a colon").optional(),
    /** The `claude` program for REVIEW_RUNNER=local. */
    REVIEW_CLAUDE_BIN: z.string().default("claude"),

    // Operations
    QS_API_URL: url(["http", "https"]).optional(),
    CORS_ORIGINS: z.string().default(""),
    SIGNUP_MODE: z.enum(["first-user", "open", "closed"]).default("first-user"),
    TRUST_PROXY: trustProxy.default("false"),
    LOGIN_MAX_FAILURES: z.coerce.number().int().min(0).default(10),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
    LOG_FORMAT: z.enum(["json", "pretty"]).default("json"),
    /** stdout (default, collected by Docker, Kubernetes or any platform) or file:/path/to/quarterstack.log */
    LOG_DESTINATION: z.string().regex(/^(stdout|file:.+)$/, "must be stdout or file:<path>").default("stdout"),
    /** Log one line per HTTP request (method, path, status, duration; never bodies or headers). */
    LOG_REQUESTS: bool.default("false"),
    BOOKMARK_FETCH: bool.default("true"),
    BOOKMARK_ALLOW_PRIVATE_HOSTS: bool.default("false"),
    SCHEDULER: z.enum(["internal", "off"]).default("internal"),
    CRON_SECRET: z.string().min(24, "at least 24 characters").optional(),
    ENCRYPTION_KEY_PREVIOUS: base64Key32.optional(),
    USAGE_SYNC_INTERVAL: positiveInt.default(60),
    USAGE_ALLOW_PRIVATE_HOSTS: bool.default("false"),
    /** Provider plugins for cloud usage: npm package names or absolute file paths, comma separated. */
    QS_PLUGINS: z.string().default("").transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean)),
    QS_SOURCE_URL: z.string().default("https://github.com/emeinardus/quarterstack"),
    PORT: positiveInt.default(8080),
  })
  .superRefine((c, ctx) => {
    const need = (cond: boolean, key: string, message: string) => {
      if (cond) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message });
    };
    const github = !!c.GITHUB_CLIENT_ID;
    need(c.AUTH_METHODS.includes("oidc") && !(c.OIDC_ISSUER && c.OIDC_CLIENT_ID && c.OIDC_CLIENT_SECRET), "OIDC_ISSUER", "OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET are required when AUTH_METHODS contains oidc");
    need(c.AUTH_METHODS.includes("github") && !github, "GITHUB_CLIENT_ID", "GitHub sign-in needs GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET");
    need(!!c.GITHUB_CLIENT_ID !== !!c.GITHUB_CLIENT_SECRET, "GITHUB_CLIENT_SECRET", "GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET must be set together");
    need(c.QUEUE_DRIVER === "redis" && !c.REDIS_URL, "REDIS_URL", "required when QUEUE_DRIVER=redis");
    need(c.MAIL_DRIVER === "smtp" && !c.SMTP_URL, "SMTP_URL", "required when MAIL_DRIVER=smtp");
    need(["postmark", "resend"].includes(c.MAIL_DRIVER) && !c.MAIL_API_KEY, "MAIL_API_KEY", `required when MAIL_DRIVER=${c.MAIL_DRIVER}`);
    need(c.STORAGE_DRIVER === "s3" && !(c.S3_BUCKET && c.S3_ACCESS_KEY && c.S3_SECRET_KEY), "S3_BUCKET", "S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY are required when STORAGE_DRIVER=s3");
    need(c.WEB_PUSH && !(c.VAPID_PUBLIC_KEY && c.VAPID_PRIVATE_KEY), "VAPID_PRIVATE_KEY", "VAPID keys are required when WEB_PUSH=on");
    need(!!c.VAPID_PUBLIC_KEY && !isVapidPublicKey(c.VAPID_PUBLIC_KEY), "VAPID_PUBLIC_KEY", "not a VAPID public key (base64url, 65 bytes); create one with `qs vapid`");
    need(!!c.VAPID_PRIVATE_KEY && !isVapidPrivateKey(c.VAPID_PRIVATE_KEY), "VAPID_PRIVATE_KEY", "not a VAPID private key (base64url, 32 bytes); create one with `qs vapid`");
    need(!!c.VAPID_SUBJECT && !/^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(c.VAPID_SUBJECT), "VAPID_SUBJECT", "must be mailto:you@example.org or an https address");
    need(c.REVIEW_RUNNER !== "off" && !c.CLAUDE_CODE_OAUTH_TOKEN, "CLAUDE_CODE_OAUTH_TOKEN", "required when REVIEW_RUNNER is not off (run `claude setup-token`)");
  });

export type QuarterstackConfig = z.infer<typeof configSchema>;
