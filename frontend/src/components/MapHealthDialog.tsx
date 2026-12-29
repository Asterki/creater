import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { api, errorMessage, type MapHealth, type MapHealthNode } from "../api";

interface MapHealthDialogProps {
  mapId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectNode: (id: string) => void;
}

export function MapHealthDialog({
  mapId,
  open,
  onOpenChange,
  onSelectNode,
}: MapHealthDialogProps) {
  const [health, setHealth] = useState<MapHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setHealth(null);
    setLoading(true);
    setError(null);
    api
      .getMapHealth(mapId)
      .then((data) => {
        if (!cancelled) setHealth(data);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mapId, open]);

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

  function select(id: string) {
    onSelectNode(id);
    onOpenChange(false);
  }

  function renderNodes(nodes: MapHealthNode[]) {
    if (nodes.length === 0) {
      return <p className="muted small-text">None.</p>;
    }
    return (
      <ul className="link-list">
        {nodes.map((node) => (
          <li key={node.id} className="link-item">
            <button type="button" className="link-button" onClick={() => select(node.id)}>
              {node.title}
            </button>
            {node.snippet && <span className="muted small-text">{node.snippet}</span>}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="dialog-scrim" role="presentation" onMouseDown={close}>
      <div
        className="dialog package-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="map-health-title"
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
        <h2 id="map-health-title">Map health</h2>
        {loading && !health ? (
          <p className="dialog-message">Checking map health…</p>
        ) : error ? (
          <p className="dialog-message" role="alert">
            {error}
          </p>
        ) : health ? (
          <div className="panel-scroll">
            <section className="panel-section">
              <div className="panel-section-head">
                <h3>Contradictions</h3>
                <span className="section-count">{health.contradictions.length}</span>
              </div>
              {health.contradictions.length === 0 ? (
                <p className="muted small-text">None.</p>
              ) : (
                <ul className="link-list">
                  {health.contradictions.map((item) => (
                    <li
                      key={`${item.left.id}-${item.right.id}`}
                      className="link-item"
                    >
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => select(item.left.id)}
                      >
                        {item.left.title}
                      </button>
                      <span className="muted small-text">{item.reason}</span>
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => select(item.right.id)}
                      >
                        {item.right.title}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="panel-section">
              <div className="panel-section-head">
                <h3>Orphans</h3>
                <span className="section-count">{health.orphans.length}</span>
              </div>
              {renderNodes(health.orphans)}
            </section>
            <section className="panel-section">
              <div className="panel-section-head">
                <h3>Open questions</h3>
                <span className="section-count">{health.open_questions.length}</span>
              </div>
              {renderNodes(health.open_questions)}
            </section>
          </div>
        ) : null}
        <div className="dialog-actions">
          <button className="button secondary" onClick={close}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
