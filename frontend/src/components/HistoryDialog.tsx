import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { api, errorMessage } from "../api";
import type { MapSnapshot, SnapshotDiff } from "../types";
import { ConfirmDialog } from "./Dialog";

interface HistoryDialogProps {
  mapId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRestored: () => void;
  onError: (message: string) => void;
}

export function HistoryDialog({
  mapId,
  open,
  onOpenChange,
  onRestored,
  onError,
}: HistoryDialogProps) {
  const [snapshots, setSnapshots] = useState<MapSnapshot[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<MapSnapshot | null>(null);
  const [compareLoadingId, setCompareLoadingId] = useState<string | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [comparison, setComparison] = useState<{
    snapshot: MapSnapshot;
    diff: SnapshotDiff;
  } | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const requestRef = useRef(0);
  const compareRequestRef = useRef(0);

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  async function reload() {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await api.listSnapshots(mapId);
      if (requestRef.current === requestId) setSnapshots(data);
    } catch (err) {
      const message = errorMessage(err);
      if (requestRef.current === requestId) {
        setError(message);
        onError(message);
      }
    } finally {
      if (requestRef.current === requestId) setLoading(false);
    }
  }

  useEffect(() => {
    compareRequestRef.current += 1;
    setCompareLoadingId(null);
    setCompareError(null);
    setComparison(null);
    if (!open) {
      requestRef.current += 1;
      setSnapshots(null);
      setPendingRestore(null);
      setLabel("");
      setError(null);
      return;
    }
    setSnapshots(null);
    void reload();
    // Reload only when the dialog opens or the map changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapId, open]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pendingRestore) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close, pendingRestore]);

  if (!open) return null;

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const trimmed = label.trim();
      await api.createSnapshot(mapId, trimmed ? trimmed : undefined);
      setLabel("");
      await reload();
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      onError(message);
    } finally {
      setSaving(false);
    }
  }

  async function handleRestore() {
    if (!pendingRestore || restoring) return;
    setRestoring(true);
    setError(null);
    try {
      await api.restoreSnapshot(mapId, pendingRestore.id);
      setComparison(null);
      setCompareError(null);
      onRestored();
      await reload();
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      onError(message);
    } finally {
      setRestoring(false);
      setPendingRestore(null);
    }
  }

  async function handleCompare(snapshot: MapSnapshot) {
    const requestId = ++compareRequestRef.current;
    setCompareError(null);
    setComparison(null);
    setCompareLoadingId(snapshot.id);
    try {
      const diff = await api.compareSnapshot(mapId, snapshot.id);
      if (compareRequestRef.current === requestId) {
        setComparison({ snapshot, diff });
      }
    } catch (err) {
      if (compareRequestRef.current !== requestId) return;
      const message = errorMessage(err);
      setCompareError(message);
      onError(message);
    } finally {
      if (compareRequestRef.current === requestId) setCompareLoadingId(null);
    }
  }

  return (
    <>
      <div className="dialog-scrim" role="presentation" onMouseDown={close}>
        <div
          className="dialog package-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="history-title"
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
          <h2 id="history-title">History</h2>
          <div className="history-save">
            <label className="field">
              <span className="field-label">Checkpoint label</span>
              <input
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder="Checkpoint"
                maxLength={120}
                disabled={saving}
              />
            </label>
            <button
              type="button"
              className="button primary small"
              onClick={() => void handleSave()}
              disabled={saving}
            >
              {saving ? "Saving…" : "Save checkpoint"}
            </button>
          </div>
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
          {loading && !snapshots ? (
            <p className="dialog-message">Loading checkpoints…</p>
          ) : snapshots ? (
            snapshots.length === 0 ? (
              <p className="dialog-message">No checkpoints yet.</p>
            ) : (
              <ul className="link-list panel-scroll">
                {snapshots.map((snapshot) => (
                  <li key={snapshot.id} className="link-item">
                    <span>
                      <strong>{snapshot.label}</strong>{" "}
                      <span className="muted small-text">{snapshot.created}</span>{" "}
                      <span className="muted small-text">{snapshot.node_count} nodes</span>
                    </span>
                    <button
                      type="button"
                      className="button secondary small"
                      onClick={() => void handleCompare(snapshot)}
                      disabled={compareLoadingId === snapshot.id}
                      aria-pressed={comparison?.snapshot.id === snapshot.id}
                    >
                      Compare
                    </button>
                    <button
                      type="button"
                      className="button secondary small"
                      onClick={() => setPendingRestore(snapshot)}
                      disabled={restoring}
                    >
                      Restore
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : null}
          {compareLoadingId && (
            <p className="dialog-message">Comparing…</p>
          )}
          {compareError && (
            <p className="inline-error" role="alert">
              {compareError}
            </p>
          )}
          {comparison && (
            <div className="history-compare">
              <h3 className="links-subhead">Changes since {comparison.snapshot.label}</h3>
              <h4 className="links-subhead">Added</h4>
              {comparison.diff.added.length === 0 ? (
                <p className="dialog-message">None.</p>
              ) : (
                <ul className="link-list">
                  {comparison.diff.added.map((node) => (
                    <li key={node.id} className="link-item">
                      <span>
                        <strong>{node.title}</strong>{" "}
                        <span className="muted small-text">{node.id}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <h4 className="links-subhead">Removed</h4>
              {comparison.diff.removed.length === 0 ? (
                <p className="dialog-message">None.</p>
              ) : (
                <ul className="link-list">
                  {comparison.diff.removed.map((node) => (
                    <li key={node.id} className="link-item">
                      <span>
                        <strong>{node.title}</strong>{" "}
                        <span className="muted small-text">{node.id}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <h4 className="links-subhead">Changed</h4>
              {comparison.diff.changed.length === 0 ? (
                <p className="dialog-message">None.</p>
              ) : (
                <ul className="link-list">
                  {comparison.diff.changed.map((item) => (
                    <li key={item.id} className="link-item">
                      <span>
                        <strong>{item.title}</strong>{" "}
                        <span className="muted small-text">{item.id}</span>{" "}
                        <span className="muted small-text">{item.fields.join(", ")}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="dialog-actions">
            <button className="button secondary" onClick={close}>
              Close
            </button>
          </div>
        </div>
      </div>
      {pendingRestore && (
        <ConfirmDialog
          title="Restore checkpoint?"
          message={`This replaces the current map and nodes with "${pendingRestore.label}".`}
          confirmLabel="Restore"
          danger
          onConfirm={() => void handleRestore()}
          onCancel={() => setPendingRestore(null)}
        />
      )}
    </>
  );
}
