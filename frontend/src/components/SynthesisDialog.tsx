import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Download, X } from "lucide-react";
import { api, errorMessage } from "../api";
import type { MapRecord, NodeSummary, SynthesisStyle } from "../types";
import { NodeTypeIcon } from "./NodeTypeIcon";

const STYLE_OPTIONS: { value: SynthesisStyle; label: string }[] = [
  { value: "brief", label: "Brief" },
  { value: "outline", label: "Outline" },
  { value: "decision-memo", label: "Decision memo" },
  { value: "research-summary", label: "Research summary" },
];

interface SynthesisDialogProps {
  map: MapRecord;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
  onError: (message: string) => void;
}

export function SynthesisDialog({
  map,
  open,
  onOpenChange,
  onChanged,
  onError,
}: SynthesisDialogProps) {
  const [style, setStyle] = useState<SynthesisStyle>("brief");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [markdown, setMarkdown] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [outcome, setOutcome] = useState(map.outcome);
  const [savingOutcome, setSavingOutcome] = useState(false);
  const [copied, setCopied] = useState(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  const visibleNodes = useMemo(
    () => map.nodes.filter((node) => node.status !== "rejected"),
    [map.nodes],
  );

  const groups = useMemo(() => {
    const titles = new Map(map.nodes.map((node) => [node.id, node.title]));
    const grouped = new Map<string, { title: string; nodes: NodeSummary[] }>();
    for (const node of visibleNodes) {
      const parentTitle = node.parent ? titles.get(node.parent) : undefined;
      const key = parentTitle ? `parent:${node.parent}` : "root";
      const group = grouped.get(key) ?? { title: parentTitle ?? "Top level", nodes: [] };
      group.nodes.push(node);
      grouped.set(key, group);
    }
    return Array.from(grouped.values()).sort((a, b) => a.title.localeCompare(b.title));
  }, [map.nodes, visibleNodes]);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    setStyle("brief");
    setSelectedIds(visibleNodes.map((node) => node.id));
    setMarkdown(null);
    setError(null);
    setOutcome(map.outcome);
    setCopied(false);
  }, [open, visibleNodes, map.outcome]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (!open) return null;

  function toggleNode(id: string) {
    setSelectedIds((ids) =>
      ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id],
    );
  }

  function selectAll() {
    setSelectedIds(visibleNodes.map((node) => node.id));
  }

  function clearSelection() {
    setSelectedIds([]);
  }

  async function handleSynthesize() {
    if (selectedIds.length === 0) {
      setError("Select at least one node.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await api.synthesizeMap(map.id, { node_ids: selectedIds, style });
      setMarkdown(result.markdown);
      onChanged();
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      onError(message);
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveOutcome() {
    setSavingOutcome(true);
    setError(null);
    try {
      await api.patchMap(map.id, { outcome });
      onChanged();
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      onError(message);
    } finally {
      setSavingOutcome(false);
    }
  }

  async function handleCopy() {
    if (markdown === null) return;
    if (!navigator.clipboard?.writeText) {
      onError("Clipboard is not available.");
      return;
    }
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  function handleDownload() {
    if (markdown === null) return;
    const blob = new Blob([markdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${map.id}.md`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="dialog-scrim" role="presentation" onMouseDown={close}>
      <div
        className="dialog synthesis-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="synthesis-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          ref={closeRef}
          className="icon-button dialog-close"
          onClick={close}
          aria-label="Close"
        >
          <X size={16} />
        </button>
        <h2 id="synthesis-title">Synthesize</h2>
        <div className="synthesis-fields">
          <label className="field">
            <span className="field-label">Format</span>
            <select
              value={style}
              onChange={(event) => setStyle(event.target.value as SynthesisStyle)}
              disabled={loading}
            >
              {STYLE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <div className="synthesis-nodes">
            <div className="synthesis-nodes-head">
              <span className="field-label">Nodes</span>
              <div className="synthesis-nodes-actions">
                <button
                  type="button"
                  className="button secondary small"
                  onClick={selectAll}
                  disabled={loading}
                >
                  Select all
                </button>
                <button
                  type="button"
                  className="button secondary small"
                  onClick={clearSelection}
                  disabled={loading}
                >
                  Clear
                </button>
              </div>
            </div>
            <div className="synthesis-node-groups">
              {groups.map((group) => (
                <section key={group.title} className="synthesis-node-group">
                  <h3>{group.title}</h3>
                  {group.nodes.map((node) => (
                    <label key={node.id} className="synthesis-node-row">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(node.id)}
                        onChange={() => toggleNode(node.id)}
                        disabled={loading}
                      />
                      <NodeTypeIcon type={node.type} size={14} />
                      <span className="synthesis-node-title">{node.title}</span>
                      <span className={`status-badge status-badge-${node.status}`}>
                        {node.status}
                      </span>
                    </label>
                  ))}
                </section>
              ))}
            </div>
          </div>
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
        </div>
        {markdown !== null && (
          <div className="synthesis-preview">
            <pre className="package-output synthesis-output" tabIndex={0}>
              {markdown}
            </pre>
            <div className="synthesis-preview-actions">
              <button type="button" className="button secondary small" onClick={() => void handleCopy()}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
                Copy Markdown
              </button>
              <button type="button" className="button secondary small" onClick={handleDownload}>
                <Download size={14} />
                Download .md
              </button>
            </div>
          </div>
        )}
        <div className="synthesis-preview">
          <label className="field">
            <span className="field-label">Outcome note</span>
            <textarea
              value={outcome}
              onChange={(event) => setOutcome(event.target.value)}
              placeholder="What came out of this map?"
              rows={3}
              maxLength={20000}
              disabled={savingOutcome}
            />
          </label>
          <div className="synthesis-preview-actions">
            <button
              type="button"
              className="button secondary small"
              onClick={() => void handleSaveOutcome()}
              disabled={savingOutcome}
            >
              {savingOutcome ? "Saving…" : "Save outcome"}
            </button>
          </div>
        </div>
        <div className="dialog-actions">
          <button className="button secondary" onClick={close}>
            Close
          </button>
          <button
            className="button primary"
            onClick={() => void handleSynthesize()}
            disabled={loading}
          >
            {loading ? "Synthesizing…" : "Preview synthesis"}
          </button>
        </div>
      </div>
    </div>
  );
}
