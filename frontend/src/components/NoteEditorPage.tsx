import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Eye, Pencil } from "lucide-react";
import { api, errorMessage } from "../api";
import type { NodeRecord } from "../types";
import { MarkdownEditor } from "./MarkdownEditor";
import { MarkdownView } from "./MarkdownView";
import { NodeTypeIcon } from "./NodeTypeIcon";

interface NoteEditorPageProps {
  node: NodeRecord;
  onClose: () => void;
  onChanged: () => void;
  onError: (message: string) => void;
  registerFlush?: (flush: (() => Promise<boolean>) | null) => void;
}

type SaveState = "idle" | "saving" | "saved" | "error";

const AUTOSAVE_DELAY_MS = 700;

export function NoteEditorPage({
  node,
  onClose,
  onChanged,
  onError,
  registerFlush,
}: NoteEditorPageProps) {
  const [title, setTitle] = useState(node.title);
  const [body, setBody] = useState(node.body);
  const [preview, setPreview] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const latestRef = useRef({ title: node.title, body: node.body });
  latestRef.current = { title, body };
  const savedRef = useRef({ title: node.title, body: node.body });
  const timerRef = useRef<number | null>(null);
  const saveChainRef = useRef<Promise<boolean>>(Promise.resolve(true));

  const saveNow = useCallback((): Promise<boolean> => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const run = async (): Promise<boolean> => {
      const payload = latestRef.current;
      const nextTitle = payload.title.trim();
      if (nextTitle === savedRef.current.title && payload.body === savedRef.current.body) {
        return true;
      }
      if (!nextTitle) {
        setSaveState("error");
        setSaveError("Title must not be empty.");
        onError("Title must not be empty.");
        return false;
      }
      setSaveState("saving");
      try {
        const updated = await api.patchNode(node.id, {
          title: nextTitle,
          body: payload.body,
          draft: false,
        });
        savedRef.current = { title: updated.title, body: updated.body };
        setSaveError(null);
        onChanged();
        const stillDirty =
          latestRef.current.title.trim() !== updated.title ||
          latestRef.current.body !== updated.body;
        setSaveState(stillDirty ? "saving" : "saved");
        return true;
      } catch (error) {
        const message = errorMessage(error);
        setSaveState("error");
        setSaveError(message);
        onError(message);
        return false;
      }
    };
    const next = saveChainRef.current.then(run, run);
    saveChainRef.current = next.catch(() => false);
    return next;
  }, [node.id, onChanged, onError]);

  useEffect(() => {
    if (title.trim() === savedRef.current.title && body === savedRef.current.body) return;
    setSaveState("saving");
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void saveNow();
    }, AUTOSAVE_DELAY_MS);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [title, body, saveNow]);

  const flush = useCallback(async () => {
    const first = await saveNow();
    if (!first) return false;
    return saveNow();
  }, [saveNow]);

  useEffect(() => {
    registerFlush?.(flush);
    return () => registerFlush?.(null);
  }, [flush, registerFlush]);

  const flushAndClose = useCallback(async () => {
    if (!(await flush())) return;
    onClose();
  }, [flush, onClose]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        void flushAndClose();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void saveNow();
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [flushAndClose, saveNow]);

  useEffect(() => {
    return () => {
      const payload = latestRef.current;
      if (
        payload.title.trim() !== savedRef.current.title ||
        payload.body !== savedRef.current.body
      ) {
        void saveNow();
      }
    };
    // Flush only on unmount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveLabel =
    saveState === "saving"
      ? "Saving…"
      : saveState === "saved"
        ? "Saved"
        : saveState === "error"
          ? "Could not save"
          : "";

  return (
    <div className="note-editor-page" role="dialog" aria-modal="true" aria-label={`Edit ${node.title}`}>
      <header className="note-editor-header">
        <button type="button" className="note-editor-back" onClick={() => void flushAndClose()}>
          <ArrowLeft size={16} /> Back to map
        </button>
        <div className="note-editor-meta">
          <span className={`panel-type-icon type-${node.type}`} aria-hidden="true">
            <NodeTypeIcon type={node.type} size={16} />
          </span>
          {node.status !== "active" && (
            <span className={`status-badge status-badge-${node.status}`}>{node.status}</span>
          )}
          {saveLabel && (
            <span className={`note-editor-save note-editor-save-${saveState}`} role="status">
              {saveLabel}
            </span>
          )}
          {saveState === "error" && (
            <>
              <span className="note-editor-error" role="alert">
                {saveError ?? "Could not save"}
              </span>
              <button type="button" className="button secondary small" onClick={() => void saveNow()}>
                Retry save
              </button>
            </>
          )}
        </div>
      </header>

      <main className="note-editor-body">
        <label className="field note-editor-title">
          <span className="field-label">Title</span>
          <input
            aria-label="Title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={200}
          />
        </label>

        <div className="note-editor-toolbar">
          <div className="note-editor-mode" role="group" aria-label="Editor mode">
            <button
              type="button"
              className={`button secondary small${preview ? "" : " is-active"}`}
              aria-pressed={!preview}
              onClick={() => setPreview(false)}
            >
              <Pencil size={14} /> Write
            </button>
            <button
              type="button"
              className={`button secondary small${preview ? " is-active" : ""}`}
              aria-pressed={preview}
              onClick={() => setPreview(true)}
            >
              <Eye size={14} /> Preview
            </button>
          </div>
        </div>

        {preview ? (
          <div className="note-editor-preview markdown-body">
            <MarkdownView source={body} />
          </div>
        ) : (
          <div className="note-editor-frame">
            <MarkdownEditor
              value={body}
              onChange={setBody}
              ariaLabel={`Markdown note for ${title || "node"}`}
              autoFocus
            />
          </div>
        )}
      </main>
    </div>
  );
}
