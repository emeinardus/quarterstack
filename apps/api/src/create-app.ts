// SPDX-License-Identifier: AGPL-3.0-only
import "reflect-metadata";
import { Module, type DynamicModule, type INestApplication } from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { firstAccountCode, AesGcmCrypto, CloudUsageService, ReleaseService, RenewingGitHubConnections, ReviewService, SnippetService, StandupService, StandupHistoryService, type ReviewGitHub, type ReviewRunner, type ReviewWorkspaces, type ReleaseClient, type UsageProvider, ApiTokenService, SkillMirror, SkillService, SkillStorageService, type SkillHost, AreaService, AccountService, AuthService, DashboardService, BookmarkService, DigestService, InboxService, GitHubDataService, GitHubService, GitHubWebhookService, NoteService, NotificationService, ProjectService, SearchService, systemClock, TaskService, type Mailer, type PageFetcher, PushService, type PushSender, type PasswordHasher , type UserId } from "@quarterstack/core";
import { exportPerson, SqlStandupRepository, SqlReviewRuleRepository, SqlReviewRunRepository, SqlSnippetRepository, SqlFocusRepository, SqlCloudAccountRepository, SqlReleaseActionRepository, SqlApiTokenRepository, SqlSkillRepository, SqlSkillStorageRepository, SqlAreaRepository, SqlBookmarkRepository, SqlDigestRepository, SqlInboxRepository, SqlGitHubConnectionRepository, SqlGitHubDataRepository, SqlIdentityRepository, SqlTrackedRepoRepository, SqlNoteRepository, SqlNotificationRepository, SqlPreferenceRepository, SqlPushSubscriptionRepository, SqlProjectRepository, SqlSearchIndex, SqlDashboardRepository, SqlPasswordResetRepository, SqlSessionRepository, SqlTaskRepository, SqlUserRepository } from "@quarterstack/db";
import { AuthGuard } from "./http/auth.guard";
import { afterAnswer, paddedTo } from "./http/background";
import { cookiePolicy } from "./http/cookies";
import { AreasController } from "./modules/areas.controller";
import { AuthController } from "./modules/auth.controller";
import { AccountController } from "./modules/account.controller";
import { DashboardController } from "./modules/dashboard.controller";
import { argon2Hasher } from "./modules/password-hasher";
import { NotesController } from "./modules/notes.controller";
import { ProjectsController } from "./modules/projects.controller";
import { SearchController } from "./modules/search.controller";
import { TasksController } from "./modules/tasks.controller";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { HealthController } from "./http/health.controller";
import { MetaController } from "./http/meta.controller";
import { SESSION_COOKIE } from "./http/cookies";
import { ProblemFilter } from "./http/problem.filter";
import { mountFrontend } from "./http/frontend";
import { SetupController } from "./setup/setup.controller";
import type { SetupService } from "./setup/setup.service";
import type { AppLogger } from "./logger";
import type { Runtime } from "./runtime";
import { BACKGROUND, DASHBOARD, ACCOUNT, ACCOUNT_MAIL, REVIEWS, RELEASES, CLOUD, API_TOKENS, SKILLS, SKILL_STORAGE, AREAS, AUTH, BOOKMARKS, COOKIE_POLICY, INBOX, CRON_SECRET, DIGEST, DIGEST_INFO, GITHUB, GITHUB_CONNECT, GITHUB_DATA, GITHUB_SETTINGS, GITHUB_WEBHOOK, LOCAL_ENABLED, NOTIFICATIONS, NOTIFICATION_INFO, PUSH, LOGGER, LOGIN_LIMITER, LOGIN_PROVIDERS, NOTES, PROJECTS, RUNTIME, SEARCH, SETTINGS, SETUP, SIGNIN_SETTINGS, TASKS, WEBHOOK_SECRET, SNIPPETS, STANDUP, STANDUP_HISTORY, PERSON_EXPORT } from "./tokens";
import { GitHubLoginProvider, OidcLoginProvider, type LoginProvider } from "./auth/login-providers";
import { ExternalAuthController, type SigninSettings } from "./modules/external-auth.controller";
import { GitHubController, type GitHubSettings } from "./modules/github.controller";
import { WebhooksController } from "./modules/webhooks.controller";
import { BookmarksController } from "./modules/bookmarks.controller";
import { DailyWorkController } from "./modules/daily-work.controller";
import { CloudController, UsageCronController } from "./modules/cloud.controller";
import { ReviewsController } from "./modules/reviews.controller";
import { SettingsController } from "./modules/settings.controller";
import { securityHeaders } from "./http/security-headers";
import { FailureLimiter } from "./http/rate-limit";
import { SettingsService } from "./settings/settings.service";
import { FetchReviewClient } from "./github/review-client";
import { GitReviewWorkspaces } from "./review/workspace";
import { reviewRunnerFor } from "./review/setup";
import { buildUsageRegistry } from "./usage/plugins";
import { SkillsController } from "./modules/skills.controller";
import { TokensController } from "./modules/tokens.controller";
import { InboxController } from "./modules/inbox.controller";
import { WebPageFetcher } from "./web/page-fetcher";
import { DigestController, type DigestInfo } from "./modules/digest.controller";
import { NotificationsController, type NotificationInfo } from "./modules/notifications.controller";
import { createMailer } from "./mail/mailers";
import { WebPushSender, vapidSubject } from "./push/web-push-sender";
import { FetchGitHubClient } from "./github/client";
import { GitHubSkillHost } from "./github/skill-host";
import { FetchReleaseClient } from "./github/release-client";
import { ReleasesController } from "./modules/releases.controller";
import { GitHubConnectFlow } from "./github/connect-flow";
import { GitHubOAuth } from "./github/oauth";
import { testConnection, type ConnectionTarget } from "./settings/connection-test";
import type { GitHubClient } from "@quarterstack/core";

@Module({})
class RootModule {}

export interface AppDeps {
  runtime: Runtime;
  logger: AppLogger;
  setup?: SetupService;
  onSetupComplete?: () => void;
  /** Override for tests; defaults to Argon2id. */
  hasher?: PasswordHasher;
  /** Override for tests; defaults to the providers enabled in AUTH_METHODS. */
  loginProviders?: LoginProvider[];
  /** Override for tests; defaults to the mailer of MAIL_DRIVER. */
  mailer?: Mailer;
  /** Override for tests; defaults to a fetcher that reads pages over the network (off with BOOKMARK_FETCH=false). */
  pageFetcher?: PageFetcher | null;
  /** Override for tests; defaults to the GitHub REST API at GITHUB_API_URL. */
  githubClient?: GitHubClient;
  /** Override for tests; defaults to GitHub. Where the skills repositories are. */
  skillHost?: SkillHost;
  releaseClient?: ReleaseClient;
  /** Overrides for tests; default to GitHub, a git checkout and the runner of REVIEW_RUNNER. */
  reviewGitHub?: ReviewGitHub;
  reviewWorkspaces?: ReviewWorkspaces;
  reviewRunner?: ReviewRunner;
  /** Override for tests; defaults to the OAuth flow of GITHUB_CLIENT_ID. */
  githubOAuth?: GitHubOAuth;
  /** Stands in for the network in connection tests. */
  connectionFetch?: typeof fetch;
  /** Extra usage providers (plugins from QS_PLUGINS, or fakes in tests). */
  usageProviders?: UsageProvider[];
  /** Override for tests; defaults to web-push with the VAPID keys (only when WEB_PUSH=on). */
  pushSender?: PushSender;
  /** Override for tests; defaults to ending the process, which a process manager then restarts. */
  onRestart?: () => void;
  /** Override for tests; defaults to QS_SUPERVISED=1 in the process environment. */
  supervised?: boolean;
}

/** Composition root: picks controllers and adapters from the runtime state only. */
export async function createApp(deps: AppDeps): Promise<INestApplication> {
  const controllers: DynamicModule["controllers"] = [HealthController, MetaController];
  const providers: DynamicModule["providers"] = [
    { provide: RUNTIME, useValue: deps.runtime },
    { provide: LOGGER, useValue: deps.logger },
  ];

  // On platforms that own the environment (serverless platforms), nothing can be written: the wizard is not mounted.
  if (deps.runtime.mode === "setup" && deps.runtime.configureVia !== "environment") {
    if (!deps.setup) throw new Error("setup mode needs a SetupService");
    controllers.push(SetupController);
    providers.push({ provide: SETUP, useValue: deps.setup }, { provide: "ON_SETUP_COMPLETE", useValue: deps.onSetupComplete ?? (() => process.exit(0)) });
  }

  if (deps.runtime.mode === "ready") {
    const { db, config } = deps.runtime;
    const users = new SqlUserRepository(db);
    const timezoneFor = async (id: UserId) => (await users.findById(id))?.timezone;
    const languageFor = async (id: UserId) => (await users.findById(id))?.language;
    const localEnabled = config.AUTH_METHODS.includes("local");
    const auth = new AuthService(users, new SqlSessionRepository(db), deps.hasher ?? argon2Hasher, systemClock, { signupMode: config.SIGNUP_MODE, localEnabled, firstAccountCode: firstAccountCode(config.SESSION_SECRET) }, new SqlIdentityRepository(db));
    const loginProviders = new Map<string, LoginProvider>();
    for (const p of deps.loginProviders ?? defaultLoginProviders(config)) loginProviders.set(p.id, p);
    const apiBase = (config.QS_API_URL ?? config.QS_PUBLIC_URL + "/api").replace(/\/+$/, "");
    const origins = config.CORS_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean);
    const signin: SigninSettings = { apiBase, webUrl: origins[0] ?? config.QS_PUBLIC_URL, allowedOrigins: [config.QS_PUBLIC_URL, ...origins], secret: config.SESSION_SECRET };
    controllers.push(DashboardController, AuthController, AccountController, ExternalAuthController, ProjectsController, AreasController, TasksController, NotesController, SearchController, GitHubController, WebhooksController, NotificationsController, DigestController, InboxController, BookmarksController, DailyWorkController, SkillsController, TokensController, CloudController, UsageCronController, ReleasesController, ReviewsController, SettingsController);
    const index = new SqlSearchIndex(db);
    const projectRepo = new SqlProjectRepository(db);
    const githubUrls = { web: config.GITHUB_URL, api: config.GITHUB_API_URL };
    const githubClient = deps.githubClient ?? new FetchGitHubClient(githubUrls, fetch, config.GITHUB_AUTH_MODE);
    const crypto = new AesGcmCrypto(config.ENCRYPTION_KEY, 1, config.ENCRYPTION_KEY_PREVIOUS);
    const githubOAuth = deps.githubOAuth ?? (config.GITHUB_CLIENT_ID && config.GITHUB_CLIENT_SECRET ? new GitHubOAuth(config.GITHUB_CLIENT_ID, config.GITHUB_CLIENT_SECRET, config.GITHUB_AUTH_MODE === "oauth" ? config.GITHUB_SCOPES : null, githubUrls) : null);
    const storedConnections = new SqlGitHubConnectionRepository(db);
    // GitHub App tokens last 8 hours; this renews them as they are read.
    const connections = githubOAuth ? new RenewingGitHubConnections(storedConnections, githubOAuth, crypto, systemClock) : storedConnections;
    const trackedRepos = new SqlTrackedRepoRepository(db);
    const taskRepo = new SqlTaskRepository(db);
    const tasks = new TaskService(taskRepo, projectRepo, systemClock, index);
    const github = new GitHubService(connections, trackedRepos, projectRepo, githubClient, crypto, systemClock);
    const githubData = new GitHubDataService(connections, trackedRepos, new SqlGitHubDataRepository(db), githubClient, crypto, systemClock, tasks);
    const skillRepo = new SqlSkillRepository(db);
    const skillStorage = new SkillStorageService(new SqlSkillStorageRepository(db), connections, deps.skillHost ?? new GitHubSkillHost(githubUrls), new SkillMirror(skillRepo, systemClock, index), crypto, systemClock);
    const skillService = new SkillService(skillRepo, projectRepo, systemClock, index, skillStorage);
    const mailer = deps.mailer ?? createMailer(config, deps.logger);
    const push =
      config.WEB_PUSH && config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY
        ? new PushService(
            new SqlPushSubscriptionRepository(db),
            deps.pushSender ?? new WebPushSender({ subject: vapidSubject(config.VAPID_SUBJECT, config.QS_PUBLIC_URL), publicKey: config.VAPID_PUBLIC_KEY, privateKey: config.VAPID_PRIVATE_KEY }),
            systemClock,
            { publicKey: config.VAPID_PUBLIC_KEY, allowedHosts: config.WEB_PUSH_ENDPOINT_HOSTS.split(",").map((h) => h.trim()).filter(Boolean) },
            deps.logger,
          )
        : null;
    const notificationInfo: NotificationInfo = {
      mailDriver: config.MAIL_DRIVER,
      mailSends: config.MAIL_DRIVER !== "log",
      language: config.NOTIFICATION_LANGUAGE,
      push: push ? push.info() : { enabled: false },
    };
    const notifications = new NotificationService(
      new SqlNotificationRepository(db),
      new SqlPreferenceRepository(db),
      users,
      mailer,
      systemClock,
      {
        language: config.NOTIFICATION_LANGUAGE, languageFor,
        mailSends: notificationInfo.mailSends,
        settingsUrl: `${signin.webUrl.replace(/\/+$/, "")}/notifications`,
      },
      push,
      new SqlFocusRepository(db),
    );
    const noteService = new NoteService(new SqlNoteRepository(db), projectRepo, systemClock, index);
    const bookmarks = new BookmarkService(new SqlBookmarkRepository(db), systemClock, deps.pageFetcher !== undefined ? deps.pageFetcher : config.BOOKMARK_FETCH ? new WebPageFetcher({ allowPrivateHosts: config.BOOKMARK_ALLOW_PRIVATE_HOSTS }) : null, index);
    const inbox = new InboxService(new SqlInboxRepository(db), noteService, tasks, bookmarks, systemClock, index);
    const digest = new DigestService(new SqlDigestRepository(db), taskRepo, new SqlGitHubDataRepository(db), connections, notifications, systemClock, { language: config.NOTIFICATION_LANGUAGE, languageFor, timezoneFor, webUrl: signin.webUrl }, deps.logger);
    const cronSecret = config.CRON_SECRET ?? null;
    const digestInfo: DigestInfo = { scheduler: config.SCHEDULER === "internal" && !deps.runtime.platformOwnsEnv ? "internal" : cronSecret ? "external" : "off", mailSends: notificationInfo.mailSends };
    const webhookSecret = config.GITHUB_WEBHOOK_SECRET ?? null;
    const githubSettings: GitHubSettings = {
      configured: !!githubOAuth,
      mode: config.GITHUB_AUTH_MODE,
      installUrl: config.GITHUB_AUTH_MODE === "app" && config.GITHUB_APP_SLUG ? `${config.GITHUB_URL.replace(/\/+$/, "")}/apps/${encodeURIComponent(config.GITHUB_APP_SLUG)}/installations/new` : null,
      scopes: config.GITHUB_AUTH_MODE === "oauth" ? config.GITHUB_SCOPES : "",
      setup: {
        registerUrl: `${config.GITHUB_URL}/settings/${config.GITHUB_AUTH_MODE === "app" ? "apps" : "applications"}/new`,
        homepageUrl: signin.webUrl,
        callbackUrl: `${apiBase}/v1/auth/github/callback`,
      },
      webhook: { enabled: !!webhookSecret, url: `${apiBase}/v1/webhooks/github` },
    };
    const cloud = new CloudUsageService(new SqlCloudAccountRepository(db), new SqlAreaRepository(db), buildUsageRegistry({ allowPrivateHosts: config.USAGE_ALLOW_PRIVATE_HOSTS, plugins: deps.usageProviders }), crypto, notifications, systemClock, { syncIntervalMinutes: config.USAGE_SYNC_INTERVAL, language: config.NOTIFICATION_LANGUAGE, languageFor, webUrl: signin.webUrl }, deps.logger);
    providers.push(
      { provide: AUTH, useValue: auth },
      { provide: ACCOUNT, useValue: new AccountService(users, new SqlSessionRepository(db), new SqlPasswordResetRepository(db), deps.hasher ?? argon2Hasher, systemClock, { localEnabled }, { tokens: new SqlApiTokenRepository(db), identities: new SqlIdentityRepository(db), push: new SqlPushSubscriptionRepository(db) }) },
      { provide: BACKGROUND, useValue: deps.runtime.platformOwnsEnv ? paddedTo(3000) : afterAnswer },
      { provide: ACCOUNT_MAIL, useValue: { mailer, sends: notificationInfo.mailSends, language: config.NOTIFICATION_LANGUAGE, webUrl: signin.webUrl } },
      { provide: PROJECTS, useValue: new ProjectService(projectRepo, systemClock, new SqlAreaRepository(db), index) },
      { provide: TASKS, useValue: tasks },
      { provide: NOTES, useValue: noteService },
      { provide: BOOKMARKS, useValue: bookmarks },
      { provide: SNIPPETS, useValue: new SnippetService(new SqlSnippetRepository(db), projectRepo, systemClock) },
      { provide: STANDUP_HISTORY, useValue: new StandupHistoryService(new SqlStandupRepository(db), new SqlDashboardRepository(db), new SqlGitHubDataRepository(db), connections, trackedRepos, new SqlReviewRunRepository(db), githubClient, crypto, systemClock, timezoneFor, deps.logger) },
      { provide: PERSON_EXPORT, useValue: (id: UserId) => exportPerson(db, id) },
      { provide: STANDUP, useValue: new StandupService(new SqlDashboardRepository(db), new SqlGitHubDataRepository(db), connections, new SqlReviewRunRepository(db), systemClock, { language: config.NOTIFICATION_LANGUAGE, languageFor }) },
      { provide: INBOX, useValue: inbox },
      { provide: SKILLS, useValue: skillService },
      { provide: SKILL_STORAGE, useValue: skillStorage },
      { provide: CLOUD, useValue: cloud },
      { provide: DASHBOARD, useValue: new DashboardService(new SqlDashboardRepository(db), new SqlGitHubDataRepository(db), connections, trackedRepos, projectRepo, users, cloud, systemClock) },
      { provide: SETTINGS, useValue: new SettingsService(db, deps.runtime.envFile, { platformOwnsEnv: deps.runtime.platformOwnsEnv === true, supervised: deps.supervised ?? process.env.QS_SUPERVISED === "1" }) },
      { provide: "CONNECTION_TEST", useValue: (target: ConnectionTarget) => testConnection(config, target, deps.connectionFetch) },
      { provide: "ON_RESTART", useValue: deps.onRestart ?? (() => process.exit(0)) },
      { provide: API_TOKENS, useValue: new ApiTokenService(new SqlApiTokenRepository(db), users, systemClock) },
      { provide: SEARCH, useValue: new SearchService(index) },
      { provide: GITHUB, useValue: github },
      { provide: GITHUB_DATA, useValue: githubData },
      {
        provide: REVIEWS,
        useValue: new ReviewService(
          new SqlReviewRuleRepository(db),
          new SqlReviewRunRepository(db),
          connections,
          trackedRepos,
          { open: (owner) => githubData.pullRequests(owner, { state: ["open"] }, 100) },
          { exists: async (owner, id) => (await skillRepo.findById(owner, id)) !== null, bundle: (owner, id, version) => skillService.bundle(owner, id, version) },
          deps.reviewGitHub ?? new FetchReviewClient(githubUrls),
          deps.reviewWorkspaces ?? new GitReviewWorkspaces(githubUrls, config.REVIEW_WORK_DIR),
          deps.reviewRunner ?? reviewRunnerFor(config),
          notifications,
          new SqlReleaseActionRepository(db),
          crypto,
          systemClock,
          { concurrency: config.REVIEW_CONCURRENCY, timeoutMs: config.REVIEW_TIMEOUT_MIN * 60_000, maxTurns: config.REVIEW_MAX_TURNS, model: config.REVIEW_MODEL?.trim() || null, maxDiffBytes: 2_000_000, webUrl: signin.webUrl, language: config.NOTIFICATION_LANGUAGE, languageFor },
        ),
      },
      { provide: RELEASES, useValue: new ReleaseService(connections, trackedRepos, deps.releaseClient ?? new FetchReleaseClient(githubUrls), new SqlReleaseActionRepository(db), crypto, systemClock) },
      { provide: GITHUB_SETTINGS, useValue: githubSettings },
      { provide: GITHUB_WEBHOOK, useValue: new GitHubWebhookService(trackedRepos, new SqlGitHubDataRepository(db), systemClock, (repo) => githubData.stillVisible(repo), { notifier: notifications, connections, language: config.NOTIFICATION_LANGUAGE, languageFor }) },
      { provide: NOTIFICATIONS, useValue: notifications },
      { provide: DIGEST, useValue: digest },
      { provide: DIGEST_INFO, useValue: digestInfo },
      { provide: CRON_SECRET, useValue: cronSecret },
      { provide: NOTIFICATION_INFO, useValue: notificationInfo },
      { provide: PUSH, useValue: push },
      { provide: WEBHOOK_SECRET, useValue: webhookSecret },
      { provide: GITHUB_CONNECT, useValue: githubOAuth ? new GitHubConnectFlow(githubOAuth, github, `${apiBase}/v1/auth/github/callback`) : null },
      { provide: AREAS, useValue: new AreaService(new SqlAreaRepository(db), systemClock) },
      { provide: COOKIE_POLICY, useValue: cookiePolicy(config.QS_PUBLIC_URL, config.CORS_ORIGINS) },
      { provide: APP_GUARD, useClass: AuthGuard },
      { provide: LOGIN_PROVIDERS, useValue: loginProviders },
      { provide: LOCAL_ENABLED, useValue: localEnabled },
      { provide: LOGIN_LIMITER, useValue: new FailureLimiter(config.LOGIN_MAX_FAILURES) },
      { provide: SIGNIN_SETTINGS, useValue: signin },
    );
  }

  const module: DynamicModule = { module: RootModule, controllers, providers };
  const app = await NestFactory.create<NestExpressApplication>(module, { logger: false, bodyParser: false, rawBody: true });
  (app.getHttpAdapter().getInstance() as Express).set("case sensitive routing", true);
  // A separately hosted frontend needs CORS, also in setup mode so it can show what is missing. It comes first:
  // without its headers a browser hides every other answer, an error included.
  const corsList = deps.runtime.mode === "ready" ? deps.runtime.config.CORS_ORIGINS : (process.env.CORS_ORIGINS ?? "");
  const origins = corsList.split(",").map((s) => s.trim()).filter(Boolean);
  if (origins.length) app.enableCors({ origin: origins, credentials: true, allowedHeaders: ["content-type", "x-csrf-token", "idempotency-key"] });
  // GitHub signs the exact bytes it sends, so the raw body is kept next to the parsed one. 1 MB is generous for any webhook payload.
  // Skills may hold files of several MiB, so their path takes larger bodies, JSON or a raw zip. A body is read before the
  // guard runs, so requests without any credentials are turned away first.
  app.use("/api/v1/skills", requireCredentials, express.json({ limit: "12mb" }), express.raw({ type: ["application/zip", "application/octet-stream"], limit: "13mb" }));
  app.useBodyParser("json", { limit: "1mb" });
  // No form parser: every client sends JSON, and a form is the one thing any other website can post here.
  const publicUrl = deps.runtime.mode === "ready" ? deps.runtime.config.QS_PUBLIC_URL : "";
  app.use(securityHeaders(publicUrl.startsWith("https://")));
  app.useGlobalFilters(new ProblemFilter((err) => deps.logger.error({ err }, "unexpected error")));
  if (deps.runtime.mode === "ready" && deps.runtime.config.TRUST_PROXY) {
    (app.getHttpAdapter().getInstance() as Express).set("trust proxy", deps.runtime.config.TRUST_PROXY);
  }
  mountFrontend(app.getHttpAdapter().getInstance() as Express, deps.runtime);
  return app;
}

/** Lets a request through to the large-body parsers only if it carries a session cookie or a bearer token. */
function requireCredentials(req: Request, res: Response, next: NextFunction) {
  // Browsers ask first whether another origin may send this, without any credentials. CORS answers that.
  if (req.method === "OPTIONS") return next();
  if (req.headers.authorization || (req.headers.cookie ?? "").includes(`${SESSION_COOKIE}=`)) return next();
  res.status(401).type("application/problem+json").json({ type: "about:blank", title: "Unauthorized", status: 401, detail: "sign in first" });
}

function defaultLoginProviders(config: import("@quarterstack/config").QuarterstackConfig): LoginProvider[] {
  const list: LoginProvider[] = [];
  if (config.AUTH_METHODS.includes("oidc") && config.OIDC_ISSUER && config.OIDC_CLIENT_ID && config.OIDC_CLIENT_SECRET) {
    list.push(new OidcLoginProvider(config.OIDC_ISSUER, config.OIDC_CLIENT_ID, config.OIDC_CLIENT_SECRET, config.OIDC_SCOPES, config.OIDC_DISPLAY_NAME));
  }
  if (config.AUTH_METHODS.includes("github") && config.GITHUB_CLIENT_ID && config.GITHUB_CLIENT_SECRET) {
    list.push(new GitHubLoginProvider(config.GITHUB_CLIENT_ID, config.GITHUB_CLIENT_SECRET, fetch, { web: config.GITHUB_URL, api: config.GITHUB_API_URL }));
  }
  return list;
}
