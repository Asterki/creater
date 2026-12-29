import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { api, errorMessage } from "../api";
import type { DecisionSummary } from "../types";
import { NodeTypeIcon } from "./NodeTypeIcon";

interface DecisionsDialogProps {
  mapId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectNode: (id: string) => void;
}

export function DecisionsDialog({
  mapId,
  open,
  onOpenChange,
  onSelectNode,
}: DecisionsDialogProps) {
  const [decisions, setDecisions] = useState<DecisionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setDecisions(null);
    setLoading(true);
    setError(null);
    api
      .listDecisions(mapId)
      .then((data) => {
        if (!cancelled) setDecisions(data);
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

  return (
    <div className="dialog-scrim" role="presentation" onMouseDown={close}>
      <div
        className="dialog decisions-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="decisions-title"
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
        <h2 id="decisions-title">Decisions</h2>
        {loading && !decisions ? (
          <p className="dialog-message">Loading decisions…</p>
        ) : error ? (
          <p className="dialog-message" role="alert">
            {error}
          </p>
        ) : decisions ? (
          decisions.length === 0 ? (
            <p className="dialog-message">No decisions yet.</p>
          ) : (
            <ul className="decision-list">
              {decisions.map((decision) => (
                <li key={decision.id}>
                  <button
                    type="button"
                    className="decision-row"
                    onClick={() => select(decision.id)}
                  >
                    <NodeTypeIcon type="decision" size={16} />
                    <span className="decision-row-main">
                      <span className="decision-row-title">{decision.title}</span>
                      {decision.snippet && (
                        <span className="decision-row-snippet">{decision.snippet}</span>
                      )}
                    </span>
                    <span className={`status-badge status-badge-${decision.status}`}>
                      {decision.status}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )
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
