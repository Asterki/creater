import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import { api, errorMessage } from "../api";
import { deriveTitle } from "../lib/format";

interface QuickCaptureDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (mapId: string) => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

export function QuickCaptureDialog({
  open,
  onOpenChange,
  onCreated,
}: QuickCaptureDialogProps) {
  const [title, setTitle] = useState("");
  const [seed, setSeed] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const seedRef = useRef<HTMLTextAreaElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const close = useCallback(() => {
    setTitle("");
    setSeed("");
    setError(null);
    onOpenChange(false);
  }, [onOpenChange]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !(event.metaKey || event.ctrlKey) ||
        !event.shiftKey ||
        event.key.toLowerCase() !== "k"
      ) {
        return;
      }
      if (
        isEditableTarget(event.target) ||
        isEditableTarget(document.activeElement)
      ) {
        return;
      }
      if (open) return;
      event.preventDefault();
      onOpenChange(true);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    seedRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (previous?.isConnected) previous.focus();
    };
  }, [open, close]);

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const focusable = panelRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable || focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (creating) return;
    const trimmedSeed = seed.trim();
    if (!trimmedSeed) {
      setError("Add an idea to capture.");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const resolvedTitle = title.trim() || deriveTitle(trimmedSeed);
      const created = await api.createMap(resolvedTitle, trimmedSeed, {
        tags: ["inbox"],
      });
      setTitle("");
      setSeed("");
      setError(null);
      onOpenChange(false);
      onCreated(created.id);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  if (!open) return null;

  return (
    <div className="dialog-scrim" role="presentation" onMouseDown={close}>
      <div
        ref={panelRef}
        className="dialog quick-capture-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-capture-title"
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={handlePanelKeyDown}
      >
        <h2 id="quick-capture-title">Capture an idea</h2>
        <form onSubmit={(event) => void handleSubmit(event)}>
          <div className="quick-capture-fields">
            <label className="field">
              <span className="field-label">Title (optional)</span>
              <input
                type="text"
                value={title}
                maxLength={120}
                disabled={creating}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Optional — leave blank to name it from the idea"
              />
            </label>
            <label className="field">
              <span className="field-label">Quick capture</span>
              <textarea
                ref={seedRef}
                value={seed}
                rows={3}
                disabled={creating}
                onChange={(event) => setSeed(event.target.value)}
                placeholder="Get the thought out of your head…"
              />
            </label>
          </div>
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="button secondary"
              disabled={creating}
              onClick={close}
            >
              Cancel
            </button>
            <button type="submit" className="button primary" disabled={creating}>
              Capture
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
