import { FormEvent, useEffect, useState } from "react";
import { ArrowLeft, Download, FolderInput, PlugZap, Save } from "lucide-react";
import { api, errorMessage } from "../api";
import type { Theme } from "../theme";
import type { AppSettings } from "../types";
import { ThemeToggle } from "./ThemeToggle";

interface SettingsPageProps {
  theme: Theme;
  onToggleTheme: () => void;
  onBack: () => void;
}

export function SettingsPage({ theme, onToggleTheme, onBack }: SettingsPageProps) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hermesUrl, setHermesUrl] = useState("");
  const [hermesProfile, setHermesProfile] = useState("");
  const [hermesKey, setHermesKey] = useState("");
  const [savingHermes, setSavingHermes] = useState(false);
  const [savingData, setSavingData] = useState(false);
  const [importing, setImporting] = useState(false);
  const [hermesStatus, setHermesStatus] = useState<string | null>(null);
  const [hermesError, setHermesError] = useState<string | null>(null);
  const [dataPath, setDataPath] = useState("");
  const [dataStatus, setDataStatus] = useState<string | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);

  async function loadSettings() {
    try {
      const next = await api.getSettings();
      setSettings(next);
      setHermesUrl(next.hermes.url ?? "");
      setHermesProfile(next.hermes.profile ?? "");
      setHermesKey("");
      setDataPath(next.data.path);
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error));
    }
  }

  useEffect(() => {
    void loadSettings();
  }, []);

  function applyHermes(next: AppSettings) {
    setSettings(next);
    setHermesUrl(next.hermes.url ?? "");
    setHermesProfile(next.hermes.profile ?? "");
    setHermesKey("");
  }

  async function saveHermes(event: FormEvent) {
    event.preventDefault();
    if (savingHermes) return;
    setSavingHermes(true);
    setHermesStatus(null);
    setHermesError(null);
    const key = hermesKey.trim();
    try {
      const next = await api.patchSettings({
        hermes: {
          url: hermesUrl.trim(),
          profile: hermesProfile.trim(),
          ...(key ? { key } : {}),
        },
      });
      applyHermes(next);
      setHermesStatus("Hermes settings saved.");
    } catch (error) {
      setHermesError(errorMessage(error));
    } finally {
      setSavingHermes(false);
    }
  }

  async function testHermes() {
    setHermesStatus(null);
    setHermesError(null);
    const key = hermesKey.trim();
    try {
      const result = await api.testHermesSettings({
        url: hermesUrl.trim(),
        profile: hermesProfile.trim(),
        ...(key ? { key } : {}),
      });
      if (result.available) {
        setHermesStatus("Connection works.");
      } else {
        setHermesError(result.reason ?? "Hermes is unavailable.");
      }
    } catch (error) {
      setHermesError(errorMessage(error));
    }
  }

  async function switchFolder(event: FormEvent) {
    event.preventDefault();
    if (savingData || !dataPath.trim()) return;
    setSavingData(true);
    setDataStatus(null);
    setDataError(null);
    try {
      const next = await api.patchSettings({ data: { path: dataPath.trim() } });
      setSettings(next);
      setDataPath(next.data.path);
      setDataStatus("Data folder switched.");
    } catch (error) {
      setDataError(errorMessage(error));
    } finally {
      setSavingData(false);
    }
  }

  async function importData(file: File) {
    setImporting(true);
    setDataStatus(null);
    setDataError(null);
    try {
      const next = await api.importSettingsData(file);
      setSettings(next);
      setDataPath(next.data.path);
      setDataStatus("Data imported and switched.");
    } catch (error) {
      setDataError(errorMessage(error));
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="settings-shell">
      <header className="settings-topbar">
        <button type="button" className="button secondary small" onClick={onBack}>
          <ArrowLeft size={15} />
          Back
        </button>
        <h1 className="settings-title">Settings</h1>
        <span aria-hidden="true" />
      </header>

      <main className="settings-workspace">
        {loadError && (
          <div className="settings-section">
            <p className="inline-error" role="alert">
              {loadError}
            </p>
            <button type="button" className="button secondary small" onClick={() => void loadSettings()}>
              Retry
            </button>
          </div>
        )}

        {settings && (
          <div className="settings-page">
            <section className="settings-section" aria-labelledby="settings-hermes-heading">
              <div className="settings-section-heading">
                <h2 id="settings-hermes-heading">Hermes</h2>
                <p>Changes apply immediately; the API key is stored on the server and never shown again.</p>
              </div>
              <form className="settings-form" onSubmit={saveHermes}>
                <label className="field">
                  <span className="field-label">Hermes URL</span>
                  <input
                    type="url"
                    value={hermesUrl}
                    onChange={(event) => setHermesUrl(event.target.value)}
                    placeholder="http://hermes:8642"
                  />
                </label>
                <label className="field">
                  <span className="field-label">Profile</span>
                  <input
                    type="text"
                    value={hermesProfile}
                    onChange={(event) => setHermesProfile(event.target.value)}
                    placeholder="Optional"
                  />
                </label>
                <label className="field">
                  <span className="field-label">API key</span>
                  <input
                    type="password"
                    value={hermesKey}
                    onChange={(event) => setHermesKey(event.target.value)}
                    placeholder={settings.hermes.key_set ? "Saved — leave blank to keep" : "Enter API key"}
                    autoComplete="off"
                  />
                </label>
                <div className="settings-actions">
                  <button type="submit" className="button primary small" disabled={savingHermes}>
                    <Save size={15} />
                    {savingHermes ? "Saving…" : "Save Hermes"}
                  </button>
                  <button type="button" className="button secondary small" onClick={() => void testHermes()}>
                    <PlugZap size={15} />
                    Test connection
                  </button>
                </div>
                {hermesStatus && (
                  <p className="settings-status" role="status">
                    {hermesStatus}
                  </p>
                )}
                {hermesError && (
                  <p className="settings-error" role="alert">
                    {hermesError}
                  </p>
                )}
              </form>
            </section>

            <section className="settings-section" aria-labelledby="settings-appearance-heading">
              <div className="settings-section-heading">
                <h2 id="settings-appearance-heading">Appearance</h2>
                <p>Light or dark theme for Creater.</p>
              </div>
              <div className="settings-appearance">
                <span>Theme</span>
                <ThemeToggle theme={theme} onToggleTheme={onToggleTheme} />
              </div>
            </section>

            <section className="settings-section" aria-labelledby="settings-data-heading">
              <div className="settings-section-heading">
                <h2 id="settings-data-heading">Data</h2>
                <p>Maps, packages, and their git history live in this folder.</p>
              </div>
              <div className="settings-data-summary">
                <span className="field-label">Current data folder</span>
                <code className="settings-data-path">{settings.data.path}</code>
                <span className="settings-hint">Default: {settings.data.default_path}</span>
              </div>
              <form className="settings-form" onSubmit={switchFolder}>
                <label className="field">
                  <span className="field-label">Switch to data folder</span>
                  <input
                    type="text"
                    value={dataPath}
                    onChange={(event) => setDataPath(event.target.value)}
                    placeholder="/path/to/data"
                  />
                </label>
                <div className="settings-actions">
                  <button type="submit" className="button secondary small" disabled={savingData}>
                    <FolderInput size={15} />
                    {savingData ? "Switching…" : "Switch folder"}
                  </button>
                </div>
              </form>
              <div className="settings-data-transfer">
                <label className="field">
                  <span className="field-label">Import data archive</span>
                  <input
                    type="file"
                    accept=".zip,application/zip"
                    disabled={importing}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void importData(file);
                      event.target.value = "";
                    }}
                  />
                </label>
                <a
                  className="button secondary small"
                  href="/api/settings/data/export"
                  download
                >
                  <Download size={15} />
                  Export data
                </a>
              </div>
              {dataStatus && (
                <p className="settings-status" role="status">
                  {dataStatus}
                </p>
              )}
              {dataError && (
                <p className="settings-error" role="alert">
                  {dataError}
                </p>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
