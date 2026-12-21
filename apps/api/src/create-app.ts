// SPDX-License-Identifier: AGPL-3.0-only
import "reflect-metadata";
import { Module, type DynamicModule, type INestApplication } from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import { AreaService, AuthService, NoteService, ProjectService, SearchService, systemClock, TaskService, type PasswordHasher } from "@quarterdeck/core";
import { SqlAreaRepository, SqlIdentityRepository, SqlNoteRepository, SqlProjectRepository, SqlSearchIndex, SqlSessionRepository, SqlTaskRepository, SqlUserRepository } from "@quarterdeck/db";
import { AuthGuard } from "./http/auth.guard";
import { cookiePolicy } from "./http/cookies";
import { AreasController } from "./modules/areas.controller";
import { AuthController } from "./modules/auth.controller";
import { argon2Hasher } from "./modules/password-hasher";
import { NotesController } from "./modules/notes.controller";
import { ProjectsController } from "./modules/projects.controller";
import { SearchController } from "./modules/search.controller";
import { TasksController } from "./modules/tasks.controller";
import type { Express } from "express";
import { HealthController } from "./http/health.controller";
import { MetaController } from "./http/meta.controller";
import { ProblemFilter } from "./http/problem.filter";
import { mountFrontend } from "./http/frontend";
import { SetupController } from "./setup/setup.controller";
import type { SetupService } from "./setup/setup.service";
import type { AppLogger } from "./logger";
import type { Runtime } from "./runtime";
import { AREAS, AUTH, COOKIE_POLICY, LOCAL_ENABLED, LOGGER, LOGIN_PROVIDERS, NOTES, PROJECTS, RUNTIME, SEARCH, SETUP, SIGNIN_SETTINGS, TASKS } from "./tokens";
import { GitHubLoginProvider, OidcLoginProvider, type LoginProvider } from "./auth/login-providers";
import { ExternalAuthController, type SigninSettings } from "./modules/external-auth.controller";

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
    const localEnabled = config.AUTH_METHODS.includes("local");
    const auth = new AuthService(users, new SqlSessionRepository(db), deps.hasher ?? argon2Hasher, systemClock, { signupMode: config.SIGNUP_MODE, localEnabled }, new SqlIdentityRepository(db));
    const loginProviders = new Map<string, LoginProvider>();
    for (const p of deps.loginProviders ?? defaultLoginProviders(config)) loginProviders.set(p.id, p);
    const apiBase = (config.QD_API_URL ?? config.QD_PUBLIC_URL + "/api").replace(/\/+$/, "");
    const origins = config.CORS_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean);
    const signin: SigninSettings = { apiBase, webUrl: origins[0] ?? config.QD_PUBLIC_URL, allowedOrigins: [config.QD_PUBLIC_URL, ...origins], secret: config.SESSION_SECRET };
    controllers.push(AuthController, ExternalAuthController, ProjectsController, AreasController, TasksController, NotesController, SearchController);
    const index = new SqlSearchIndex(db);
    const projectRepo = new SqlProjectRepository(db);
    providers.push(
      { provide: AUTH, useValue: auth },
      { provide: PROJECTS, useValue: new ProjectService(projectRepo, systemClock, index) },
      { provide: TASKS, useValue: new TaskService(new SqlTaskRepository(db), projectRepo, systemClock, index) },
      { provide: NOTES, useValue: new NoteService(new SqlNoteRepository(db), projectRepo, systemClock, index) },
      { provide: SEARCH, useValue: new SearchService(index) },
      { provide: AREAS, useValue: new AreaService(new SqlAreaRepository(db), systemClock) },
      { provide: COOKIE_POLICY, useValue: cookiePolicy(config.QD_PUBLIC_URL, config.CORS_ORIGINS) },
      { provide: APP_GUARD, useClass: AuthGuard },
      { provide: LOGIN_PROVIDERS, useValue: loginProviders },
      { provide: LOCAL_ENABLED, useValue: localEnabled },
      { provide: SIGNIN_SETTINGS, useValue: signin },
    );
  }

  const module: DynamicModule = { module: RootModule, controllers, providers };
  const app = await NestFactory.create(module, { logger: false, bodyParser: true });
  app.useGlobalFilters(new ProblemFilter((err) => deps.logger.error({ err }, "unexpected error")));
  if (deps.runtime.mode === "ready" && deps.runtime.config.TRUST_PROXY) {
    (app.getHttpAdapter().getInstance() as Express).set("trust proxy", true);
  }
  // A separately hosted frontend needs CORS, also in setup mode so it can show what is missing.
  const corsList = deps.runtime.mode === "ready" ? deps.runtime.config.CORS_ORIGINS : (process.env.CORS_ORIGINS ?? "");
  const origins = corsList.split(",").map((s) => s.trim()).filter(Boolean);
  if (origins.length) app.enableCors({ origin: origins, credentials: true, allowedHeaders: ["content-type", "x-csrf-token", "idempotency-key"] });
  mountFrontend(app.getHttpAdapter().getInstance() as Express, deps.runtime);
  return app;
}

function defaultLoginProviders(config: import("@quarterdeck/config").QuarterdeckConfig): LoginProvider[] {
  const list: LoginProvider[] = [];
  if (config.AUTH_METHODS.includes("oidc") && config.OIDC_ISSUER && config.OIDC_CLIENT_ID && config.OIDC_CLIENT_SECRET) {
    list.push(new OidcLoginProvider(config.OIDC_ISSUER, config.OIDC_CLIENT_ID, config.OIDC_CLIENT_SECRET, config.OIDC_SCOPES, config.OIDC_DISPLAY_NAME));
  }
  if (config.AUTH_METHODS.includes("github") && config.GITHUB_CLIENT_ID && config.GITHUB_CLIENT_SECRET) {
    list.push(new GitHubLoginProvider(config.GITHUB_CLIENT_ID, config.GITHUB_CLIENT_SECRET));
  }
  return list;
}
