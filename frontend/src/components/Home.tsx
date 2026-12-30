import { FormEvent, useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronDown, CircleHelp, Inbox, LoaderCircle, Plus, Search, Settings, Shuffle } from "lucide-react";
import { api, errorMessage } from "../api";
import { deriveTitle, formatDate } from "../lib/format";
import { MAP_TEMPLATES, applyTemplate } from "../lib/templates";
import type { Theme } from "../theme";
import type { MapStatus, MapSummary, OpenQuestion, RediscoveryResult } from "../types";
import { NodeTypeIcon } from "./NodeTypeIcon";
import { ThemeToggle } from "./ThemeToggle";

const MAP_STATUSES: MapStatus[] = ["shaping", "parked", "committed", "archived"];

const SEED_PROMPTS = [
  "A question I can't shake",
  "A tool I wish existed",
  "Something I keep noticing",
];

const GLYPH_LAYOUTS = [
  [
    { x: 8, y: 17, type: "idea" },
    { x: 21, y: 8, type: "question" },
    { x: 36, y: 14, type: "evidence" },
    { x: 27, y: 25, type: "branch" },
  ],
  [
    { x: 9, y: 10, type: "idea" },
    { x: 24, y: 16, type: "decision" },
    { x: 36, y: 24, type: "question" },
    { x: 15, y: 26, type: "branch" },
  ],
  [
    { x: 10, y: 23, type: "idea" },
    { x: 19, y: 9, type: "evidence" },
    { x: 34, y: 12, type: "branch" },
    { x: 35, y: 26, type: "question" },
  ],
];

function hashString(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0;
  }
  return Math.abs(hash);
}

function MapGlyph({ seed }: { seed: string }) {
  const points = GLYPH_LAYOUTS[hashString(seed) % GLYPH_LAYOUTS.length];
  return (
    <span className="map-glyph" aria-hidden="true">
      <svg viewBox="0 0 44 32">
        <path
          className="map-glyph-line"
          d={`M${points[0].x} ${points[0].y} L${points[1].x} ${points[1].y} L${points[2].x} ${points[2].y} M${points[0].x} ${points[0].y} L${points[3].x} ${points[3].y}`}
        />
        {points.map((point, index) => (
          <rect
            key={index}
            className={`map-glyph-node map-glyph-${point.type}`}
            x={point.x - 3}
            y={point.y - 2.5}
            width="6"
            height="5"
            rx="1.5"
          />
        ))}
      </svg>
    </span>
  );
}

interface HomeProps {
  eventTick: number;
  onOpenMap: (mapId: string, focusNodeId?: string) => void;
  onOpenSettings: () => void;
  onOpenQuestions: () => void;
  onOpenSearch: () => void;
  onOpenCapture: () => void;
  theme: Theme;
  onToggleTheme: () => void;
}

export function Home({
  eventTick,
  onOpenMap,
  onOpenSettings,
  onOpenQuestions,
  onOpenSearch,
  onOpenCapture,
  theme,
  onToggleTheme,
}: HomeProps) {
  const [maps, setMaps] = useState<MapSummary[]>([]);
  const [questions, setQuestions] = useState<OpenQuestion[]>([]);
  const [rediscovery, setRediscovery] = useState<RediscoveryResult | null>(null);
  const [rediscoverLoading, setRediscoverLoading] = useState(false);
  const [rediscoverSeed, setRediscoverSeed] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [seed, setSeed] = useState("");
  const [status, setStatus] = useState<MapStatus>("shaping");
  const [tags, setTags] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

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
    api
      .listQuestions()
      .then((rows) => {
        if (!cancelled) setQuestions(rows);
      })
      .catch(() => {
        // Questions are optional on the landing page; maps still render if this fails.
      });
    return () => {
      cancelled = true;
    };
  }, [eventTick]);

  useEffect(() => {
    let cancelled = false;
    setRediscoverLoading(true);
    api
      .rediscovery(rediscoverSeed === 0 ? undefined : { seed: rediscoverSeed })
      .then((data) => {
        if (!cancelled) setRediscovery(data);
      })
      .catch(() => {
        if (!cancelled) setRediscovery(null);
      })
      .finally(() => {
        if (!cancelled) setRediscoverLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [eventTick, rediscoverSeed]);

  const sortedMaps = [...maps].sort((a, b) => b.updated.localeCompare(a.updated));
  const parkedMaps = sortedMaps.filter((map) => map.status === "parked");
  const visibleMaps = sortedMaps.filter((map) => map.status !== "parked");
  const revisitQuestions: OpenQuestion[] = [];
  const seenQuestionIds = new Set<string>();
  for (const question of questions) {
    if (seenQuestionIds.has(question.id)) continue;
    seenQuestionIds.add(question.id);
    revisitQuestions.push(question);
    if (revisitQuestions.length === 3) break;
  }
  const showRevisit = parkedMaps.length > 0 || revisitQuestions.length > 0;
  const pair = rediscovery?.pair ?? null;
  const revisitRows = rediscovery?.revisit ?? [];
  const showRediscover = pair !== null || revisitRows.length > 0;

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
      const parsedTags = tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean);
      const created = await api.createMap(resolvedTitle, seed.trim(), {
        status,
        tags: parsedTags,
      });
      setTitle("");
      setSeed("");
      setStatus("shaping");
      setTags("");
      setTemplateId("");
      setOptionsOpen(false);
      onOpenMap(created.id);
    } catch (error) {
      setCreateError(errorMessage(error));
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="home-shell">
      <div className="home-ambient" aria-hidden="true">
        <span className="ambient-glow ambient-glow-green" />
        <span className="ambient-glow ambient-glow-blue" />
        <span className="ambient-glow ambient-glow-purple" />
        <span className="ambient-glow ambient-glow-warm" />
      </div>
      <header className="home-topbar">
        <div className="home-brand">
          <div className="brand-mark" aria-hidden="true">
            <span className="brand-mark-dot" />
            <span className="brand-mark-line" />
          </div>
          <h1 className="home-brand-name">Creater</h1>
        </div>
        <div className="home-topbar-actions">
          <button type="button" className="button secondary small" onClick={onOpenCapture}>
            <Inbox size={15} />
            Capture
          </button>
          <button type="button" className="button secondary small" onClick={onOpenSearch}>
            <Search size={15} />
            Search
          </button>
          <button type="button" className="button secondary small" onClick={onOpenQuestions}>
            <CircleHelp size={15} />
            Questions
          </button>
          <button type="button" className="button secondary small" onClick={onOpenSettings}>
            <Settings size={15} />
            Settings
          </button>
          <ThemeToggle theme={theme} onToggleTheme={onToggleTheme} />
        </div>
      </header>

      <main className="home-workspace">
        <section className="home-hero" aria-labelledby="new-idea-heading">
          <div className="hero-constellation" aria-hidden="true">
            <svg
              className="hero-constellation-lines"
              viewBox="0 0 1000 420"
              preserveAspectRatio="none"
            >
              <path d="M 146 112 C 250 126, 328 168, 398 198" />
              <path d="M 846 94 C 742 124, 668 160, 604 194" />
              <path d="M 170 348 C 276 318, 340 288, 402 252" />
              <path d="M 858 344 C 748 316, 680 286, 600 252" />
            </svg>
            <span className="orbit-node orbit-node-question">
              <NodeTypeIcon type="question" size={13} />
              Question
            </span>
            <span className="orbit-node orbit-node-evidence">
              <NodeTypeIcon type="evidence" size={13} />
              Evidence
            </span>
            <span className="orbit-node orbit-node-decision">
              <NodeTypeIcon type="decision" size={13} />
              Decision
            </span>
            <span className="orbit-node orbit-node-branch">
              <NodeTypeIcon type="branch" size={13} />
              Branch
            </span>
          </div>
          <h2 id="new-idea-heading" className="home-hero-title">
            <span>What are we</span> <span>creating today?</span>
          </h2>
          <form onSubmit={handleSubmit} className="new-idea-form">
            <div className="idea-composer">
              <textarea
                ref={textareaRef}
                aria-label="Idea"
                value={seed}
                onChange={(event) => setSeed(event.target.value)}
                placeholder="Start with a sentence, a question, a half-formed thought…"
                rows={3}
              />
              <div className="idea-composer-bar">
                <button
                  type="button"
                  className="composer-options-toggle"
                  aria-label="Map options"
                  aria-expanded={optionsOpen}
                  aria-controls="composer-options"
                  onClick={() => setOptionsOpen((open) => !open)}
                >
                  <ChevronDown size={17} aria-hidden="true" />
                </button>
                <button type="submit" className="button primary" disabled={creating}>
                  {creating ? <LoaderCircle size={16} className="spin" /> : <Plus size={16} />}
                  {creating ? "Saving…" : "Create map"}
                </button>
              </div>
              {optionsOpen && (
                <div className="composer-options" id="composer-options">
                  <label className="field">
                    <span className="field-label">Template</span>
                    <select
                      value={templateId}
                      onChange={(event) => {
                        const nextId = event.target.value;
                        setTemplateId(nextId);
                        const template =
                          MAP_TEMPLATES.find((item) => item.id === nextId) ?? null;
                        const next = applyTemplate(template, { title, seed, tags, status });
                        setTitle(next.title);
                        setSeed(next.seed);
                        setTags(next.tags);
                        setStatus(next.status);
                      }}
                    >
                      <option value="">None</option>
                      {MAP_TEMPLATES.map((template) => (
                        <option key={template.id} value={template.id}>
                          {template.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span className="field-label">Working title</span>
                    <input
                      type="text"
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      placeholder="Optional — leave blank to name it from the idea"
                      maxLength={120}
                    />
                  </label>
                  <div className="composer-options-row">
                    <label className="field">
                      <span className="field-label">Status</span>
                      <select
                        value={status}
                        onChange={(event) => setStatus(event.target.value as MapStatus)}
                      >
                        {MAP_STATUSES.map((option) => (
                          <option key={option} value={option}>
                            {option.charAt(0).toUpperCase() + option.slice(1)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span className="field-label">Tags</span>
                      <input
                        type="text"
                        value={tags}
                        onChange={(event) => setTags(event.target.value)}
                        placeholder="work, urgent"
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>
            {createError && (
              <p className="inline-error" role="alert">
                {createError}
              </p>
            )}
          </form>
          <div className="seed-prompts">
            {SEED_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="seed-prompt"
                onClick={() => {
                  setSeed(prompt);
                  textareaRef.current?.focus();
                }}
              >
                {prompt}
              </button>
            ))}
          </div>
        </section>

        <section className="maps-panel" aria-labelledby="maps-heading">
          <div className="section-heading maps-heading-row">
            <h2 id="maps-heading">Maps</h2>
            {!loading && visibleMaps.length > 0 && (
              <span className="maps-count">
                {visibleMaps.length} {visibleMaps.length === 1 ? "map" : "maps"}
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
          {!loading && !loadError && maps.length === 0 && (
            <div className="maps-empty">
              <p className="maps-empty-title">No maps yet.</p>
              <p>Start with an idea above.</p>
            </div>
          )}
          {!loading && visibleMaps.length > 0 && (
            <ul className="map-list">
              {visibleMaps.map((map) => (
                <li key={map.id}>
                  <button className="map-row" onClick={() => onOpenMap(map.id)}>
                    <MapGlyph seed={`${map.id}:${map.title}`} />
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

        {showRediscover && (
          <section className="maps-panel rediscover-panel" aria-labelledby="rediscover-heading">
            <div className="section-heading maps-heading-row">
              <h2 id="rediscover-heading">Rediscover</h2>
              <button
                type="button"
                className="button secondary small"
                disabled={rediscoverLoading}
                onClick={() => setRediscoverSeed((value) => value + 1)}
              >
                <Shuffle size={15} />
                Shuffle
              </button>
            </div>
            {pair && (
              <div className="rediscover-pair">
                {(["left", "right"] as const).map((side) => {
                  const node = pair[side];
                  return (
                    <div key={side} className="rediscover-node">
                      <span className="rediscover-node-map">{node.map_title}</span>
                      <span className="rediscover-node-title">{node.title}</span>
                      {node.snippet && (
                        <span className="rediscover-node-snippet">{node.snippet}</span>
                      )}
                      <button
                        type="button"
                        className="button secondary small"
                        onClick={() => onOpenMap(node.map_id, node.id)}
                      >
                        Open {side}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            {revisitRows.length > 0 && (
              <ul className="map-list question-list">
                {revisitRows.map((item) => (
                  <li key={`${item.kind}-${item.id}`}>
                    <button
                      type="button"
                      className="question-row"
                      onClick={() =>
                        item.kind === "question"
                          ? onOpenMap(item.map_id, item.id)
                          : onOpenMap(item.map_id)
                      }
                    >
                      <span className="question-row-main">
                        <span className="question-row-map">
                          {item.kind === "question"
                            ? item.meta
                            : `Map · updated ${formatDate(item.meta)}`}
                        </span>
                        <span className="question-row-title">{item.title}</span>
                      </span>
                      <ArrowRight size={17} className="map-row-arrow" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {!loading && showRevisit && (
          <section className="maps-panel revisit-panel" aria-labelledby="revisit-heading">
            <div className="section-heading maps-heading-row">
              <h2 id="revisit-heading">Revisit</h2>
              <button type="button" className="button secondary small" onClick={onOpenQuestions}>
                Open questions
              </button>
            </div>
            <div className="revisit-lists">
              {parkedMaps.length > 0 && (
                <ul className="map-list">
                  {parkedMaps.map((map) => (
                    <li key={map.id}>
                      <button className="map-row" onClick={() => onOpenMap(map.id)}>
                        <MapGlyph seed={`${map.id}:${map.title}`} />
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
                        <span className={`status-pill map-status-${map.status}`}>
                          {map.status}
                        </span>
                        <ArrowRight size={17} className="map-row-arrow" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {revisitQuestions.length > 0 && (
                <ul className="map-list question-list">
                  {revisitQuestions.map((question) => (
                    <li key={question.id}>
                      <button
                        type="button"
                        className="question-row"
                        onClick={() => onOpenMap(question.map_id, question.id)}
                      >
                        <span className="question-row-main">
                          <span className="question-row-map">{question.map_title}</span>
                          <span className="question-row-title">{question.title}</span>
                          {question.snippet && (
                            <span className="question-row-snippet">{question.snippet}</span>
                          )}
                        </span>
                        <ArrowRight size={17} className="map-row-arrow" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
