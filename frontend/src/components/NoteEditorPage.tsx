import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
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
  presentation?: boolean;
}

type SaveState = "idle" | "saving" | "saved" | "error";
type RecordingState = "idle" | "recording" | "uploading";

const AUTOSAVE_DELAY_MS = 700;
const IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|gif|svg)$/i;

function escapeMarkdownLabel(value: string): string {
  return value.replace(/\]/g, "\\]").replace(/[\r\n]+/g, " ").trim();
}

export function NoteEditorPage({
  node,
  onClose,
  onChanged,
  onError,
  registerFlush,
  presentation = false,
}: NoteEditorPageProps) {
  const pageRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const element = pageRef.current;
    if (!element) return;
    if (presentation) element.setAttribute("inert", "");
    else element.removeAttribute("inert");
  }, [presentation]);
  const [title, setTitle] = useState(node.title);
  const [body, setBody] = useState(node.body);
  const [preview, setPreview] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [cursorTarget, setCursorTarget] = useState<{ start: number; end: number } | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [recording, setRecording] = useState<RecordingState>("idle");
  const latestRef = useRef({ title: node.title, body: node.body });
  latestRef.current = { title, body };
  const savedRef = useRef({ title: node.title, body: node.body });
  const timerRef = useRef<number | null>(null);
  const saveChainRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const selectionRef = useRef({ start: node.body.length, end: node.body.length });
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mountedRef = useRef(true);
  const voiceSupported =
    typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  const busy = busyAction !== null;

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

  const reportActionError = useCallback(
    (message: string) => {
      setActionError(message);
      onError(message);
    },
    [onError],
  );

  const insertMarkdown = useCallback((snippet: string) => {
    const current = latestRef.current.body;
    const start = Math.min(selectionRef.current.start, current.length);
    const end = Math.max(start, Math.min(selectionRef.current.end, current.length));
    const next = current.slice(0, start) + snippet + current.slice(end);
    setBody(next);
    latestRef.current = { ...latestRef.current, body: next };
    const cursor = start + snippet.length;
    selectionRef.current = { start: cursor, end: cursor };
    setCursorTarget({ start: cursor, end: cursor });
  }, []);

  const handleBodyChange = useCallback((value: string) => {
    setBody(value);
    selectionRef.current = { start: value.length, end: value.length };
  }, []);

  const stopStream = useCallback(() => {
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
  }, []);

  const uploadVoice = useCallback(
    async (blob: Blob) => {
      setBusyAction("voice");
      try {
        const file = new File([blob], "voice-memo.webm", { type: "audio/webm" });
        const attachment = await api.uploadAttachment(node.map, file);
        insertMarkdown(`[Voice memo](${attachment.url})`);
      } catch (error) {
        reportActionError(errorMessage(error));
      } finally {
        if (mountedRef.current) {
          setRecording("idle");
          setBusyAction(null);
        }
      }
    },
    [insertMarkdown, node.map, reportActionError],
  );

  const startRecording = useCallback(async () => {
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.getUserMedia) return;
    setActionError(null);
    setBusyAction("voice");
    try {
      const stream = await mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        chunksRef.current = [];
        recorderRef.current = null;
        void uploadVoice(blob);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording("recording");
    } catch (error) {
      const failedRecorder = recorderRef.current;
      recorderRef.current = null;
      if (failedRecorder) {
        failedRecorder.onstop = null;
        failedRecorder.ondataavailable = null;
      }
      chunksRef.current = [];
      stopStream();
      if (mountedRef.current) {
        setRecording("idle");
        reportActionError(errorMessage(error));
      }
    } finally {
      if (mountedRef.current) setBusyAction(null);
    }
  }, [reportActionError, stopStream, uploadVoice]);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    setRecording("uploading");
    try {
      recorder.stop();
    } catch (error) {
      reportActionError(errorMessage(error));
      setRecording("idle");
    }
    stopStream();
  }, [reportActionError, stopStream]);

  const cancelRecording = useCallback(() => {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    chunksRef.current = [];
    if (recorder) {
      recorder.onstop = null;
      recorder.ondataavailable = null;
      try {
        if (recorder.state !== "inactive") recorder.stop();
      } catch {
        // Recorder already stopped; just discard.
      }
    }
    stopStream();
    setRecording("idle");
  }, [stopStream]);

  useEffect(() => {
    return () => {
      mountedRef.current = false;
      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (recorder) {
        recorder.onstop = null;
        recorder.ondataavailable = null;
        try {
          if (recorder.state !== "inactive") recorder.stop();
        } catch {
          // Recorder already stopped.
        }
      }
      const stream = streamRef.current;
      streamRef.current = null;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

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

  const handleAttach = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (!file) return;
      setActionError(null);
      setBusyAction("attach");
      try {
        const attachment = await api.uploadAttachment(node.map, file);
        const name = escapeMarkdownLabel(attachment.name || file.name);
        const snippet = IMAGE_EXTENSIONS.test(name)
          ? `![${name}](${attachment.url})`
          : `[${name}](${attachment.url})`;
        insertMarkdown(snippet);
      } catch (error) {
        reportActionError(errorMessage(error));
      } finally {
        if (mountedRef.current) setBusyAction(null);
      }
    },
    [insertMarkdown, node.map, reportActionError],
  );

  const handleSketch = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (!file) return;
      setActionError(null);
      setBusyAction("sketch");
      try {
        const attachment = await api.uploadAttachment(node.map, file);
        insertMarkdown(`![Sketch](${attachment.url})`);
      } catch (error) {
        reportActionError(errorMessage(error));
      } finally {
        if (mountedRef.current) setBusyAction(null);
      }
    },
    [insertMarkdown, node.map, reportActionError],
  );

  const submitLink = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const requestedUrl = linkUrl.trim();
      if (!requestedUrl) return;
      setActionError(null);
      setBusyAction("link");
      try {
        const metadata = await api.captureLink(requestedUrl);
        const targetUrl = metadata.url || requestedUrl;
        const description = metadata.description?.trim();
        const title = escapeMarkdownLabel(metadata.title || targetUrl);
        const snippet = `[${title}](${targetUrl})${
          description ? `\n\n${description}` : ""
        }`;
        insertMarkdown(snippet);
        setLinkUrl("");
        setLinkOpen(false);
      } catch (error) {
        reportActionError(errorMessage(error));
      } finally {
        if (mountedRef.current) setBusyAction(null);
      }
    },
    [insertMarkdown, linkUrl, reportActionError],
  );

  const saveLabel =
    saveState === "saving"
      ? "Saving…"
      : saveState === "saved"
        ? "Saved"
        : saveState === "error"
          ? "Could not save"
          : "";

  return (
    <div
      ref={pageRef}
      className={`note-editor-page${presentation ? " is-presentation-hidden" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Edit ${node.title}`}
      aria-hidden={presentation || undefined}
    >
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
          <div className="note-editor-actions" role="group" aria-label="Insert content">
            <label className="button secondary small note-editor-attach">
              Attach file
              <input
                type="file"
                aria-label="Attach file"
                className="sr-only"
                disabled={busy}
                onChange={(event) => void handleAttach(event)}
              />
            </label>
            <label className="button secondary small note-editor-attach">
              Sketch image
              <input
                type="file"
                accept="image/*"
                aria-label="Sketch image"
                className="sr-only"
                disabled={busy}
                onChange={(event) => void handleSketch(event)}
              />
            </label>
            <button
              type="button"
              className="button secondary small"
              aria-expanded={linkOpen}
              disabled={busy}
              onClick={() => setLinkOpen((open) => !open)}
            >
              Add link
            </button>
            {voiceSupported ? (
              recording === "recording" ? (
                <>
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={busy}
                    onClick={stopRecording}
                  >
                    Stop
                  </button>
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={busy}
                    onClick={cancelRecording}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="button secondary small"
                  disabled={busy || recording !== "idle"}
                  onClick={() => void startRecording()}
                >
                  Voice memo
                </button>
              )
            ) : (
              <>
                <button type="button" className="button secondary small" disabled>
                  Voice memo
                </button>
                <span className="note-editor-hint">
                  Voice memos aren&apos;t supported in this browser.
                </span>
              </>
            )}
          </div>
        </div>

        {actionError && (
          <div className="note-editor-error" role="alert">
            {actionError}
          </div>
        )}

        {linkOpen && (
          <form className="note-editor-link-form" onSubmit={(event) => void submitLink(event)}>
            <input
              aria-label="Link URL"
              placeholder="https://…"
              value={linkUrl}
              disabled={busy}
              onChange={(event) => setLinkUrl(event.target.value)}
            />
            <button
              type="submit"
              className="button secondary small"
              disabled={busy || !linkUrl.trim()}
            >
              Insert link
            </button>
          </form>
        )}

        {preview ? (
          <div className="note-editor-preview markdown-body">
            <MarkdownView source={body} />
          </div>
        ) : (
          <div className="note-editor-frame">
            <MarkdownEditor
              value={body}
              onChange={handleBodyChange}
              onSelectionChange={(start, end) => {
                selectionRef.current = { start, end };
              }}
              selection={cursorTarget ?? undefined}
              ariaLabel={`Markdown note for ${title || "node"}`}
              autoFocus
            />
          </div>
        )}
      </main>
    </div>
  );
}
