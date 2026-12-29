import { FormEvent, useEffect, useRef, useState } from "react";
import { Bot, ChevronDown, Send, Square } from "lucide-react";
import {
  getHermesMessages,
  getHermesOptions,
  resolveHermesApproval,
  streamHermes,
  type HermesEvent,
  type HermesOptions,
  type HermesRequest,
} from "../hermes";

interface HermesDockProps {
  mapId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  promptRequest?: { id: number; text: string } | null;
}

type Entry =
  | { id: string; kind: "user"; text: string }
  | { id: string; kind: "assistant"; text: string; streaming?: boolean }
  | { id: string; kind: "tool"; name: string; status: string; preview?: string }
  | {
      id: string;
      kind: "approval";
      runId: string;
      requestId?: string;
      command: string;
      choices: string[];
      pending?: "once" | "deny";
      resolved?: "once" | "deny";
    }
  | { id: string; kind: "error"; text: string };

interface ModelPrefs {
  provider?: string;
  model?: string;
  reasoning?: string;
}

const MODEL_KEY = "creater.hermes.model";
const REASONING_LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];

function loadModelPrefs(): ModelPrefs {
  try {
    const raw = window.localStorage.getItem(MODEL_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as ModelPrefs;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveModelPrefs(prefs: ModelPrefs): void {
  try {
    window.localStorage.setItem(MODEL_KEY, JSON.stringify(prefs));
  } catch {
    // Preferences still apply for this session when storage is blocked.
  }
}

function clearModelPrefs(): void {
  try {
    window.localStorage.removeItem(MODEL_KEY);
  } catch {
    // Ignore blocked storage.
  }
}

export function HermesDock({ mapId, open, onOpenChange, promptRequest }: HermesDockProps) {
  const [options, setOptions] = useState<HermesOptions | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [messages, setMessages] = useState<Entry[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const initialPrefs = useRef(loadModelPrefs());
  const [provider, setProvider] = useState(initialPrefs.current.provider ?? "");
  const [model, setModel] = useState(initialPrefs.current.model ?? "");
  const [reasoning, setReasoning] = useState(initialPrefs.current.reasoning ?? "");
  const abortRef = useRef<AbortController | null>(null);
  const idRef = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const transcriptRef = useRef<HTMLDivElement | null>(null);
  const prefsAppliedRef = useRef(false);
  const lastPromptIdRef = useRef<number | null>(null);
  const available = options?.available === true;

  const nextId = () => {
    idRef.current += 1;
    return `entry-${idRef.current}`;
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setOptionsError(null);
    getHermesOptions()
      .then((result) => {
        if (cancelled) return;
        setOptions(result);
        if (!prefsAppliedRef.current) {
          prefsAppliedRef.current = true;
          if (!provider && result.current_provider) setProvider(result.current_provider);
          if (!model && result.current_model) setModel(result.current_model);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setOptionsError(error instanceof Error ? error.message : "Hermes is not reachable.");
        }
      });
    getHermesMessages(mapId)
      .then((rows) => {
        if (cancelled) return;
        setMessages((prev) => {
          if (prev.length > 0) return prev;
          return rows.map((row) => ({
            id: nextId(),
            kind: row.role === "user" ? ("user" as const) : ("assistant" as const),
            text: row.content,
          }));
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // Load options/history when the dock opens for a map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mapId]);

  useEffect(() => {
    if (open && available) inputRef.current?.focus();
  }, [open, available]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (modelOpen) {
        setModelOpen(false);
        return;
      }
      if (!busy) onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, busy, modelOpen, onOpenChange]);

  useEffect(() => {
    const node = transcriptRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, busy]);

  useEffect(() => {
    if (!promptRequest || promptRequest.id === lastPromptIdRef.current) return;
    lastPromptIdRef.current = promptRequest.id;
    setInput(promptRequest.text);
    onOpenChange(true);
    inputRef.current?.focus();
  }, [promptRequest, onOpenChange]);

  const unavailableReason = optionsError ?? (options && !options.available ? options.reason : null);
  const providers = options?.providers ?? [];
  const activeProvider = providers.find((item) => item.id === provider);
  const modelChoices = activeProvider
    ? activeProvider.models
    : Array.from(new Set(providers.flatMap((item) => item.models)));
  const modelOptions =
    model && !modelChoices.includes(model) ? [model, ...modelChoices] : modelChoices;

  function appendAssistant(delta: string) {
    setMessages((prev) => {
      const next = [...prev];
      const last = next[next.length - 1];
      if (last?.kind === "assistant" && last.streaming) {
        next[next.length - 1] = { ...last, text: last.text + delta };
      } else {
        next.push({ id: nextId(), kind: "assistant", text: delta, streaming: true });
      }
      return next;
    });
  }

  function handleEvent(event: HermesEvent) {
    if (event.type === "text") {
      appendAssistant(event.text);
    } else if (event.type === "tool") {
      setMessages((prev) => [
        ...prev,
        {
          id: nextId(),
          kind: "tool",
          name: event.name,
          status: event.status,
          preview: event.preview,
        },
      ]);
    } else if (event.type === "approval") {
      setMessages((prev) => [
        ...prev,
        {
          id: nextId(),
          kind: "approval",
          runId: event.run_id,
          requestId: event.request_id,
          command: event.command,
          choices: event.choices,
        },
      ]);
    } else if (event.type === "error") {
      setMessages((prev) => [
        ...prev,
        { id: nextId(), kind: "error", text: event.message },
      ]);
    }
  }

  async function sendMessage() {
    const text = input.trim();
    if (!text || busy || !available) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setInput("");
    setModelOpen(false);
    if (!open) onOpenChange(true);
    setMessages((prev) => [...prev, { id: nextId(), kind: "user", text }]);
    const request: HermesRequest = { message: text };
    if (provider) request.provider = provider;
    if (model) request.model = model;
    if (reasoning) request.reasoning = reasoning;
    try {
      for await (const event of streamHermes(mapId, request, controller.signal)) {
        if (controller.signal.aborted) break;
        handleEvent(event);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const message = error instanceof Error ? error.message : "Hermes request failed.";
        setMessages((prev) => [
          ...prev,
          { id: nextId(), kind: "error", text: message },
        ]);
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
      setMessages((prev) =>
        prev.map((entry) =>
          entry.kind === "assistant" && entry.streaming
            ? { ...entry, streaming: false }
            : entry,
        ),
      );
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void sendMessage();
  }

  function stop() {
    abortRef.current?.abort();
  }

  function saveModelSelection() {
    const prefs: ModelPrefs = {};
    if (provider) prefs.provider = provider;
    if (model) prefs.model = model;
    if (reasoning) prefs.reasoning = reasoning;
    saveModelPrefs(prefs);
    setModelOpen(false);
  }

  function clearModelSelection() {
    clearModelPrefs();
    setProvider(options?.current_provider ?? "");
    setModel(options?.current_model ?? "");
    setReasoning("");
    setModelOpen(false);
  }

  async function handleApproval(entry: Extract<Entry, { kind: "approval" }>, choice: "once" | "deny") {
    if (entry.pending) return;
    setMessages((prev) =>
      prev.map((item) =>
        item.id === entry.id && item.kind === "approval" ? { ...item, pending: choice } : item,
      ),
    );
    try {
      await resolveHermesApproval(entry.runId, entry.requestId, choice);
      setMessages((prev) =>
        prev.map((item) =>
          item.id === entry.id && item.kind === "approval"
            ? { ...item, pending: undefined, resolved: choice }
            : item,
        ),
      );
    } catch (error) {
      setMessages((prev) => [
        ...prev.map((item) =>
          item.id === entry.id && item.kind === "approval" ? { ...item, pending: undefined } : item,
        ),
        {
          id: nextId(),
          kind: "error" as const,
          text: error instanceof Error ? error.message : "Could not resolve approval.",
        },
      ]);
    }
  }

  const modelLabel = model || options?.current_model || "default";

  return (
    <div className={`hermes-dock${open ? " is-open" : ""}`} aria-label="Hermes assistant">
      {modelOpen && (
        <div className="hermes-model-popover">
          <label className="meta-field">
            <span className="meta-label">Provider</span>
            <select value={provider} onChange={(event) => setProvider(event.target.value)}>
              <option value="">Hermes default</option>
              {providers.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="meta-field">
            <span className="meta-label">Model</span>
            <select
              value={modelChoices.includes(model) || !model ? model : model}
              onChange={(event) => setModel(event.target.value)}
            >
              <option value="">Hermes default</option>
              {modelOptions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="meta-field">
            <span className="meta-label">Reasoning</span>
            <select value={reasoning} onChange={(event) => setReasoning(event.target.value)}>
              <option value="">Hermes default</option>
              {REASONING_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </label>
          <div className="subform-actions">
            <button type="button" className="button secondary small" onClick={clearModelSelection}>
              Clear
            </button>
            <button type="button" className="button primary small" onClick={saveModelSelection}>
              Save
            </button>
          </div>
        </div>
      )}

      {open && (
        <section className="hermes-sheet" aria-label="Hermes conversation">
          <header className="hermes-sheet-header">
            <div className="hermes-sheet-title">
              <Bot size={15} aria-hidden="true" /> Hermes
            </div>
            <button
              type="button"
              className="icon-button small"
              onClick={() => onOpenChange(false)}
              aria-label="Collapse Hermes"
              title="Collapse"
            >
              <ChevronDown size={15} />
            </button>
          </header>
          {unavailableReason && <p className="hermes-unavailable">{unavailableReason}</p>}
          <div className="hermes-transcript" ref={transcriptRef} aria-live="polite">
            {messages.length === 0 && !unavailableReason && (
              <p className="hermes-empty">Ask Hermes to shape this map.</p>
            )}
            {messages.map((entry) => {
              if (entry.kind === "user") {
                return (
                  <div key={entry.id} className="hermes-message hermes-message-user">
                    <span className="hermes-role">You</span>
                    <p>{entry.text}</p>
                  </div>
                );
              }
              if (entry.kind === "assistant") {
                return (
                  <div key={entry.id} className="hermes-message hermes-message-assistant">
                    <span className="hermes-role">Hermes</span>
                    <p>{entry.text}</p>
                  </div>
                );
              }
              if (entry.kind === "tool") {
                return (
                  <div key={entry.id} className="hermes-tool-line">
                    <span>
                      {entry.name} · {entry.status}
                    </span>
                    {entry.preview && <span>{entry.preview}</span>}
                  </div>
                );
              }
              if (entry.kind === "error") {
                return (
                  <div key={entry.id} className="hermes-message hermes-message-error" role="alert">
                    {entry.text}
                  </div>
                );
              }
              return (
                <div key={entry.id} className="hermes-approval-card">
                  <span className="hermes-role">Approval needed</span>
                  <code>{entry.command}</code>
                  {entry.resolved ? (
                    <span className="hermes-approval-resolved">
                      {entry.resolved === "once" ? "Approved once" : "Denied"}
                    </span>
                  ) : (
                    <div className="hermes-approval-actions">
                      <button
                        type="button"
                        className="button primary small"
                        disabled={Boolean(entry.pending)}
                        onClick={() => void handleApproval(entry, "once")}
                      >
                        {entry.pending === "once" ? "Approving…" : "Approve once"}
                      </button>
                      <button
                        type="button"
                        className="button danger small"
                        disabled={Boolean(entry.pending)}
                        onClick={() => void handleApproval(entry, "deny")}
                      >
                        {entry.pending === "deny" ? "Denying…" : "Deny"}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {busy && messages[messages.length - 1]?.kind !== "assistant" && (
              <div className="hermes-tool-line">Thinking…</div>
            )}
          </div>
        </section>
      )}

      <form className="hermes-composer" onSubmit={handleSubmit}>
        <textarea
          ref={inputRef}
          aria-label="Ask Hermes"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void sendMessage();
            }
          }}
          placeholder={available ? "Ask Hermes…" : "Hermes unavailable"}
          rows={1}
          disabled={!available || busy}
        />
        <button
          type="button"
          className="button secondary small hermes-model-button"
          onClick={() => setModelOpen((value) => !value)}
          title="Model settings"
          aria-label={`Model (${modelLabel})`}
        >
          {modelLabel}
        </button>
        {busy ? (
          <button type="button" className="button secondary small" onClick={stop}>
            <Square size={13} /> Stop
          </button>
        ) : (
          <button type="submit" className="button primary small" disabled={!available || !input.trim()}>
            <Send size={13} /> Send
          </button>
        )}
      </form>
    </div>
  );
}
