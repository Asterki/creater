import { FormEvent, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, LoaderCircle, Search } from "lucide-react";
import { api, errorMessage } from "../api";
import { NODE_STATUSES, NODE_TYPES, type NodeStatus, type NodeType, type SearchResult } from "../types";

interface SearchPageProps {
  onBack: () => void;
  onOpenResult: (mapId: string, nodeId: string) => void;
}

const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export function SearchPage({ onBack, onOpenResult }: SearchPageProps) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [tag, setTag] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [knownTags, setKnownTags] = useState<string[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const requestRef = useRef(0);

  const trimmedQuery = query.trim();

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  async function runSearch(value: string) {
    clearTimer();
    const requestId = ++requestRef.current;
    if (!value.trim()) {
      setResults([]);
      setSearched(false);
      setLoading(false);
      setLoadError(null);
      return;
    }
    const filters: { type?: NodeType; status?: NodeStatus; tag?: string } = {};
    if (type) filters.type = type as NodeType;
    if (status) filters.status = status as NodeStatus;
    if (tag) filters.tag = tag;
    setLoading(true);
    try {
      const rows = await api.search(value, filters);
      if (requestId !== requestRef.current) return;
      setResults(rows);
      setSearched(true);
      setLoadError(null);
      setKnownTags((current) => {
        const merged = new Set(current);
        for (const row of rows) {
          for (const item of row.tags) merged.add(item);
        }
        return [...merged].sort((left, right) => left.localeCompare(right));
      });
    } catch (error) {
      if (requestId !== requestRef.current) return;
      setResults([]);
      setSearched(true);
      setLoadError(errorMessage(error));
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }

  useEffect(() => {
    clearTimer();
    requestRef.current += 1;
    if (!query.trim()) {
      setResults([]);
      setSearched(false);
      setLoading(false);
      setLoadError(null);
      return;
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void runSearch(query);
    }, 250);
    return clearTimer;
    // runSearch reads the current filters; query and filters are the debounce inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, type, status, tag]);

  useEffect(
    () => () => {
      clearTimer();
      requestRef.current += 1;
    },
    [],
  );

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void runSearch(query);
  }

  const showPrompt = trimmedQuery === "";
  const tagOptions =
    tag && !knownTags.includes(tag) ? [...knownTags, tag].sort((left, right) => left.localeCompare(right)) : knownTags;

  return (
    <div className="settings-shell">
      <header className="settings-topbar">
        <button type="button" className="button secondary small" onClick={onBack}>
          <ArrowLeft size={15} />
          Back
        </button>
        <h1 className="settings-title">Search</h1>
        <span aria-hidden="true" />
      </header>

      <main className="settings-workspace">
        <section className="settings-section" aria-labelledby="search-heading">
          <div className="settings-section-heading">
            <h2 id="search-heading">Search maps</h2>
          </div>

          <form className="search-form" onSubmit={handleSubmit}>
            <input
              type="text"
              aria-label="Search ideas"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search ideas across maps…"
            />
            <button type="submit" className="button primary small">
              <Search size={15} />
              Search
            </button>
          </form>

          <div className="search-filters">
            <label className="field">
              <span className="field-label">Type</span>
              <select value={type} onChange={(event) => setType(event.target.value)}>
                <option value="">All types</option>
                {NODE_TYPES.map((option) => (
                  <option key={option} value={option}>
                    {capitalize(option)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Status</span>
              <select value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">All statuses</option>
                {NODE_STATUSES.filter((option) => option !== "rejected").map((option) => (
                  <option key={option} value={option}>
                    {capitalize(option)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Tag</span>
              <select value={tag} onChange={(event) => setTag(event.target.value)}>
                <option value="">All tags</option>
                {tagOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {showPrompt && <p className="questions-empty">Search across your maps.</p>}
          {!showPrompt && loading && (
            <div className="maps-loading">
              <LoaderCircle size={18} className="spin" /> Searching…
            </div>
          )}
          {!showPrompt && loadError && (
            <p className="inline-error" role="alert">
              {loadError}
            </p>
          )}
          {!showPrompt && !loading && !loadError && searched && results.length === 0 && (
            <p className="questions-empty">No matches.</p>
          )}
          {!showPrompt && results.length > 0 && (
            <ul className="map-list question-list">
              {results.map((result) => (
                <li key={`${result.map_id}:${result.id}`}>
                  <button
                    type="button"
                    className="question-row"
                    onClick={() => onOpenResult(result.map_id, result.id)}
                  >
                    <span className="question-row-main">
                      <span className="question-row-map">{result.map_title}</span>
                      <span className="question-row-title">{result.title}</span>
                      {result.snippet && (
                        <span className="question-row-snippet">{result.snippet}</span>
                      )}
                      <span className="search-result-meta">
                        <span className={`status-badge status-badge-${result.status}`}>
                          {result.status}
                        </span>
                        <span className="question-row-map">{result.type}</span>
                      </span>
                    </span>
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
