// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import { api, loadRuntimeConfig, setCsrfToken, type AuthStatus, type RuntimeConfig, type User } from "./api";
import { Auth } from "./Auth";
import { Account } from "./Account";
import { Activity } from "./Activity";
import { ResetPassword } from "./ResetPassword";
import { Capture } from "./Capture";
import { Dashboard } from "./Dashboard";
import { GitHub } from "./GitHub";
import { Knowledge } from "./Knowledge";
import { Cloud } from "./Cloud";
import { Releases } from "./Releases";
import { Reviews } from "./Reviews";
import { Skills } from "./Skills";
import { Tokens } from "./Tokens";
import { Settings } from "./Settings";
import { More } from "./More";
import { Notifications } from "./Notifications";
import { Projects } from "./Projects";
import { Setup } from "./Setup";
import { Shell } from "./Shell";
import { Tasks } from "./Tasks";
import { lang, setLang, t } from "./i18n";

export function App() {
  const [config, setConfig] = useState<RuntimeConfig | null>(null);
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    (async () => {
      const c = await loadRuntimeConfig();
      setConfig(c);
      if (!c.setupMode) {
        const s = await api<AuthStatus>(c.apiUrl, "/v1/auth/status");
        setCsrfToken(s.csrfToken);
        setStatus(s);
        // Back from an external provider: drop ?login=ok from the address bar.
        if (new URLSearchParams(location.search).has("login")) history.replaceState(null, "", location.pathname);
      }
    })().catch((e) => setError(String(e)));
  }, []);

  // The language saved with the account wins over this browser's choice (setLang reloads the page).
  useEffect(() => {
    if (status?.user && status.language && status.language !== lang) setLang(status.language);
  }, [status]);

  // The dot on "Mehr": how many notifications are unread, looked up again when the person comes back to the tab.
  const apiUrl = config?.apiUrl;
  const signedIn = !!status?.user;
  useEffect(() => {
    if (!apiUrl || !signedIn) return;
    const check = () => api<{ unread: number }>(apiUrl, "/v1/notifications?unread=true&limit=1").then((r) => setUnread(r.unread), () => undefined);
    void check();
    const onVisible = () => document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [apiUrl, signedIn]);

  if (error) return <div className="wizard"><h1>{t("Server not reachable", "Server nicht erreichbar")}</h1><p className="muted">{error}</p></div>;
  if (!config) return null;
  if (config.setupMode && config.configureVia === "environment") {
    return (
      <div className="wizard">
        <h1>{t("Backend not configured yet", "Backend noch nicht konfiguriert")}</h1>
        <p className="muted">{t("This backend gets its values from the platform. Missing:", "Dieses Backend bekommt seine Werte von der Plattform. Es fehlen:")}</p>
        <div className="code">{(config.missing ?? []).join("\n")}</div>
      </div>
    );
  }
  if (config.setupMode) return <Setup apiUrl={config.apiUrl} />;
  if (!status) return null;
  if (location.pathname === "/reset") return <ResetPassword apiUrl={config.apiUrl} />;
  const signedInNow = (user: User) => {
    setStatus({ ...status, signedIn: true, user });
    // Fetched again for what belongs to the account, such as the saved language.
    api<AuthStatus>(config.apiUrl, "/v1/auth/status").then((s) => { setCsrfToken(s.csrfToken); setStatus(s); }, () => undefined);
  };
  if (!status.user) return <Auth apiUrl={config.apiUrl} signupOpen={status.signupOpen} methods={status.methods} passwordReset={status.passwordReset ?? null} onSignedIn={signedInNow} />;

  const logout = async () => {
    await api(config.apiUrl, "/v1/auth/logout", { method: "POST" });
    setCsrfToken(null);
    setStatus({ ...status, signedIn: false, user: null });
  };

  return (
    <Shell apiUrl={config.apiUrl} user={status.user} onLogout={logout} unread={unread}>
      <Page path={location.pathname} apiUrl={config.apiUrl} />
    </Shell>
  );
}

function Page({ path, apiUrl }: { path: string; apiUrl: string }) {
  if (path === "/") return <Dashboard apiUrl={apiUrl} />;
  if (path.startsWith("/tasks")) return <Tasks apiUrl={apiUrl} />;
  if (path.startsWith("/projects")) return <Projects apiUrl={apiUrl} />;
  if (path.startsWith("/knowledge")) return <Knowledge apiUrl={apiUrl} />;
  if (path.startsWith("/capture")) return <Capture apiUrl={apiUrl} />;
  if (path.startsWith("/github/activity")) return <Activity apiUrl={apiUrl} />;
  if (path.startsWith("/github")) return <GitHub apiUrl={apiUrl} />;
  if (path.startsWith("/notifications")) return <Notifications apiUrl={apiUrl} />;
  if (path.startsWith("/releases")) return <Releases apiUrl={apiUrl} />;
  if (path.startsWith("/reviews")) return <Reviews apiUrl={apiUrl} />;
  if (path.startsWith("/cloud")) return <Cloud apiUrl={apiUrl} />;
  if (path.startsWith("/skills")) return <Skills apiUrl={apiUrl} />;
  if (path.startsWith("/tokens")) return <Tokens apiUrl={apiUrl} />;
  if (path.startsWith("/settings")) return <Settings apiUrl={apiUrl} />;
  if (path.startsWith("/account")) return <Account apiUrl={apiUrl} />;
  if (path.startsWith("/more")) return <More apiUrl={apiUrl} />;
  return <p className="muted">{t("This page does not exist.", "Diese Seite gibt es nicht.")}</p>;
}
