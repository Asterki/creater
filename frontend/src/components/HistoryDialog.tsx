import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { api, errorMessage } from "../api";
import type { MapSnapshot } from "../types";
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
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const requestRef = useRef(0);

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
