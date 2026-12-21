// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import { loadRuntimeConfig, type RuntimeConfig } from "./api";
import { Setup } from "./Setup";
import { Shell } from "./Shell";

export function App() {
  const [config, setConfig] = useState<RuntimeConfig | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadRuntimeConfig().then(setConfig, (e) => setError(String(e)));
  }, []);

  if (error) return <div className="wizard"><h1>Server nicht erreichbar</h1><p className="muted">{error}</p></div>;
  if (!config) return null;
  if (config.setupMode && config.configureVia === "environment") {
    return (
      <div className="wizard">
        <h1>Backend noch nicht konfiguriert</h1>
        <p className="muted">Dieses Backend bekommt seine Werte von der Plattform (z. B. Vercel). Es fehlen:</p>
        <div className="code">{(config.missing ?? []).join("\n")}</div>
      </div>
    );
  }
  if (config.setupMode) return <Setup apiUrl={config.apiUrl} />;

  return (
    <Shell>
      <div className="stack">
        <div className="small muted">Quarterdeck {config.version}</div>
        <h1>Heute</h1>
        <div className="card" style={{ padding: 20 }}>
          <p style={{ margin: 0 }}>Die Instanz läuft. Anmeldung, Projekte und Tasks kommen in den nächsten Sprints.</p>
        </div>
      </div>
    </Shell>
  );
}
