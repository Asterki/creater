import { FormEvent, useEffect, useState } from "react";
import { ArrowRight, ChevronDown, LoaderCircle, Plus, Settings } from "lucide-react";
import { api, errorMessage } from "../api";
import { deriveTitle, formatDate } from "../lib/format";
import type { Theme } from "../theme";
import type { MapSummary } from "../types";
import { ThemeToggle } from "./ThemeToggle";

interface HomeProps {
  eventTick: number;
  onOpenMap: (mapId: string) => void;
  onOpenSettings: () => void;
  theme: Theme;
  onToggleTheme: () => void;
}

export function Home({ eventTick, onOpenMap, onOpenSettings, theme, onToggleTheme }: HomeProps) {
  const [maps, setMaps] = useState<MapSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [seed, setSeed] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [titleOpen, setTitleOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .listMaps()
      .then((rows) => {
        if (cancelled) return;
        setMaps(rows);
        setLoadError(null);
      })
      .catch((error) => {
        if (!cancelled) setLoadError(errorMessage(error));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [eventTick]);

  const sortedMaps = [...maps].sort((a, b) => b.updated.localeCompare(a.updated));

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() && !seed.trim()) {
      setCreateError("Add a title or an idea to start.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const resolvedTitle = title.trim() || deriveTitle(seed);
      const created = await api.createMap(resolvedTitle, seed.trim());
      setTitle("");
      setSeed("");
      setTitleOpen(false);
      onOpenMap(created.id);
    } catch (error) {
      setCreateError(errorMessage(error));
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="home-shell">
      <header className="home-topbar">
        <div className="home-brand">
          <div className="brand-mark" aria-hidden="true">
            <span className="brand-mark-dot" />
            <span className="brand-mark-line" />
          </div>
          <h1 className="home-brand-name">Creater</h1>
        </div>
        <div className="home-topbar-actions">
          <button type="button" className="button secondary small" onClick={onOpenSettings}>
            <Settings size={15} />
            Settings
          </button>
          <ThemeToggle theme={theme} onToggleTheme={onToggleTheme} />
        </div>
      </header>

      <main className="home-workspace">
        <section className="home-hero" aria-labelledby="new-idea-heading">
          <h2 id="new-idea-heading" className="home-hero-title">
            What are we creating today?
          </h2>
          <form onSubmit={handleSubmit} className="new-idea-form">
            <div className="idea-composer">
              <textarea
                aria-label="Idea"
                value={seed}
                onChange={(event) => setSeed(event.target.value)}
                placeholder="Describe an idea or paste a paragraph…"
                rows={3}
              />
              <div className="idea-composer-bar">
                <button
                  type="button"
                  className="title-disclosure"
                  aria-expanded={titleOpen}
                  onClick={() => setTitleOpen((open) => !open)}
                >
                  <ChevronDown size={14} aria-hidden="true" />
                  <span>{title.trim() || "Working title"}</span>
                  <span className="title-optional">Optional</span>
                </button>
                <button type="submit" className="button primary" disabled={creating}>
                  {creating ? <LoaderCircle size={16} className="spin" /> : <Plus size={16} />}
                  {creating ? "Saving…" : "Create map"}
                </button>
              </div>
            </div>
            {titleOpen && (
              <label className="field home-title-field">
                <span className="field-label">Working title</span>
                <input
                  type="text"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Optional — leave blank to name it from the idea"
                  maxLength={120}
                />
              </label>
            )}
            {createError && (
              <p className="inline-error" role="alert">
                {createError}
              </p>
            )}
          </form>
        </section>

        <section className="maps-panel" aria-labelledby="maps-heading">
          <div className="section-heading maps-heading-row">
            <h2 id="maps-heading">Maps</h2>
            {!loading && maps.length > 0 && (
              <span className="maps-count">
                {maps.length} {maps.length === 1 ? "map" : "maps"}
              </span>
            )}
          </div>

          {loading && (
            <div className="maps-loading">
              <LoaderCircle size={18} className="spin" /> Loading maps…
            </div>
          )}
          {loadError && (
            <p className="inline-error" role="alert">
              {loadError}
            </p>
          )}
          {!loading && !loadError && sortedMaps.length === 0 && (
            <div className="maps-empty">
              <p className="maps-empty-title">No maps yet.</p>
              <p>Start with an idea above.</p>
            </div>
          )}
          {!loading && sortedMaps.length > 0 && (
            <ul className="map-list">
              {sortedMaps.map((map) => (
                <li key={map.id}>
                  <button className="map-row" onClick={() => onOpenMap(map.id)}>
                    <div className="map-row-main">
                      <span className="map-row-title">{map.title}</span>
                      <span className="map-row-meta">
                        {map.node_count} {map.node_count === 1 ? "node" : "nodes"}
                        <span className="meta-dot" aria-hidden="true">
                          ·
                        </span>
                        updated {formatDate(map.updated)}
                      </span>
                    </div>
                    <span className={`status-pill map-status-${map.status}`}>{map.status}</span>
                    <ArrowRight size={17} className="map-row-arrow" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
