import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  Ban,
  Check,
  Link2,
  Pause,
  Pencil,
  Plus,
  Trash2,
  Unlink,
  X,
} from "lucide-react";
import { api, errorMessage } from "../api";
import { movesFor, type ThinkingMoveId } from "../lib/thinkingMoves";
import {
  NODE_COLORS,
  NODE_ICONS,
  NODE_TYPES,
  type LinkRel,
  type MapRecord,
  type NodeColor,
  type NodeIcon,
  type NodeRecord,
  type NodeStatus,
  type NodeType,
  type RelatedNode,
} from "../types";
import { MarkdownView } from "./MarkdownView";
import { NodeTypeIcon } from "./NodeTypeIcon";

function parseTags(value: string): string[] {
  return value
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

interface SidePanelProps {
  map: MapRecord;
  nodeId: string;
  node: NodeRecord | null;
  onClose: () => void;
  onSelectNode: (nodeId: string | null) => void;
  onEditNote: (nodeId: string) => void;
  onStartLink: (nodeId: string) => void;
  onChanged: () => void;
  onError: (message: string) => void;
  onThinkingMove: (moveId: ThinkingMoveId) => void;
  onOpenRelated?: (mapId: string, nodeId: string) => void;
  presentation?: boolean;
}

export function SidePanel({
  map,
  nodeId,
  node,
  onClose,
  onSelectNode,
  onEditNote,
  onStartLink,
  onChanged,
  onError,
  onThinkingMove,
  onOpenRelated,
  presentation = false,
}: SidePanelProps) {
  const panelRef = useRef<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [related, setRelated] = useState<RelatedNode[]>([]);

  const [childOpen, setChildOpen] = useState(false);
  const [childType, setChildType] = useState<NodeType>("concept");
  const [childTitle, setChildTitle] = useState("");
  const [childBody, setChildBody] = useState("");

  const [answer, setAnswer] = useState("");
  const [answerOpen, setAnswerOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [tagsInput, setTagsInput] = useState("");

  useEffect(() => {
    const element = panelRef.current;
    if (!element) return;
    if (presentation) element.setAttribute("inert", "");
    else element.removeAttribute("inert");
  }, [presentation]);

  useEffect(() => {
    let cancelled = false;
    setRelated([]);
    if (!nodeId) return;
    api
      .relatedNodes(nodeId)
      .then((items) => {
        if (!cancelled) setRelated(items);
      })
      .catch(() => {
        if (!cancelled) setRelated([]);
      });
    return () => {
      cancelled = true;
    };
  }, [nodeId]);

  const nodesById = useMemo(() => new Map(map.nodes.map((item) => [item.id, item])), [map.nodes]);
  const parentNode = node?.parent ? nodesById.get(node.parent) : undefined;
  const hasChildren = useMemo(
    () => map.nodes.some((item) => item.parent === nodeId),
    [map.nodes, nodeId],
  );
  const isCenter = node?.parent === null && node?.type === "idea";
  const incoming = useMemo(() => {
    const list: { sourceId: string; sourceTitle: string; rel: LinkRel }[] = [];
    for (const item of map.nodes) {
      for (const edge of item.edges) {
        if (edge.to === nodeId) {
          list.push({ sourceId: item.id, sourceTitle: item.title, rel: edge.rel });
        }
      }
    }
    return list;
  }, [map.nodes, nodeId]);
  async function run(action: () => Promise<void>, fallbackMessage: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      onError(`${fallbackMessage}: ${message}`);
    } finally {
      setBusy(false);
    }
  }

  function handleSaveTags(event: FormEvent) {
    event.preventDefault();
    if (!node) return;
    const tags = parseTags(tagsInput);
    run(async () => {
      await api.patchNode(node.id, { tags });
      setTagsOpen(false);
      onChanged();
    }, "Could not save tags").catch(() => undefined);
  }

  function handleTypeChange(nextType: NodeType) {
    if (!node) return;
    run(async () => {
      await api.patchNode(node.id, { type: nextType, draft: false });
      onChanged();
    }, "Could not change type").catch(() => undefined);
  }

  function handleStatusChange(nextStatus: NodeStatus) {
    if (!node) return;
    run(async () => {
      const payload: Record<string, unknown> = { status: nextStatus, draft: false };
      if (nextStatus !== "rejected") payload.rejected_reason = null;
      await api.patchNode(node.id, payload);
      onChanged();
    }, "Could not change status").catch(() => undefined);
  }

  function handleColorChange(nextColor: NodeColor) {
    if (!node) return;
    run(async () => {
      await api.patchNode(node.id, { color: nextColor });
      onChanged();
    }, "Could not change color").catch(() => undefined);
  }

  function handleIconChange(nextIcon: NodeIcon) {
    if (!node) return;
    run(async () => {
      await api.patchNode(node.id, { icon: nextIcon });
      onChanged();
    }, "Could not change icon").catch(() => undefined);
  }

  function handlePark() {
    if (!node) return;
    const nextStatus = node.status === "parked" ? "active" : "parked";
    run(async () => {
      await api.patchNode(node.id, { status: nextStatus, draft: false });
      onChanged();
    }, "Could not park node").catch(() => undefined);
  }

  function handleReject(event: FormEvent) {
    event.preventDefault();
    if (!node) return;
    if (!rejectReason.trim()) {
      setError("A reason is required to reject a node.");
      return;
    }
    run(async () => {
      await api.patchNode(node.id, {
        status: "rejected",
        rejected_reason: rejectReason.trim(),
        draft: false,
      });
      setRejectReason("");
      setRejectOpen(false);
      onChanged();
    }, "Could not reject node").catch(() => undefined);
  }

  function handleAnswer(event: FormEvent) {
    event.preventDefault();
    if (!node) return;
    if (!answer.trim()) {
      setError("Write an answer first.");
      return;
    }
    run(async () => {
      let updated = await api.answerQuestion(node.id, answer.trim());
      if (updated.draft) {
        updated = await api.patchNode(node.id, { draft: false });
      }
      setAnswer("");
      onChanged();
    }, "Could not answer question").catch(() => undefined);
  }

  function handleAddChild(event: FormEvent) {
    event.preventDefault();
    if (!node) return;
    if (!childTitle.trim()) {
      setError("Give the new node a title.");
      return;
    }
    run(async () => {
      const created = await api.addNode(map.id, {
        type: childType,
        title: childTitle.trim(),
        body: childBody,
        parent: node.id,
        draft: false,
      });
      setChildTitle("");
      setChildBody("");
      setChildOpen(false);
      onChanged();
      onSelectNode(created.id);
    }, "Could not add child").catch(() => undefined);
  }


  function handleUnlink(from: string, to: string, rel: LinkRel) {
    run(async () => {
      await api.unlinkNodes(from, to, rel);
      onChanged();
    }, "Could not remove link").catch(() => undefined);
  }

  function handleDelete() {
    if (!node) return;
    run(async () => {
      await api.deleteNode(node.id);
      onChanged();
      onSelectNode(node.parent ?? null);
    }, "Could not delete node").catch(() => undefined);
  }

  function handleAcceptDraft() {
    if (!node) return;
    run(async () => {
      await api.patchNode(node.id, { draft: false });
      onChanged();
    }, "Could not accept draft").catch(() => undefined);
  }

  function handleDiscardDraft() {
    if (!node) return;
    run(async () => {
      await api.deleteNode(node.id);
      onChanged();
      onSelectNode(node.parent ?? null);
    }, "Could not discard draft").catch(() => undefined);
  }

  return (
    <aside
      ref={panelRef}
      className={`side-panel${presentation ? " is-presentation-hidden" : ""}`}
      aria-label="Node details"
      aria-hidden={presentation || undefined}
    >
      <div className="panel-header">
        <div className="panel-header-label">
          {node ? (
            <>
              <span className={`panel-type-icon type-${node.type}`}>
                <NodeTypeIcon type={node.type} size={16} />
              </span>
              {node.status !== "active" && (
                <span className={`status-badge status-badge-${node.status}`}>{node.status}</span>
              )}
              {node.draft && <span className="draft-chip">draft</span>}
            </>
          ) : (
            <span>Loading node…</span>
          )}
        </div>
        <button className="icon-button" onClick={onClose} aria-label="Close node panel">
          <X size={18} />
        </button>
      </div>

      {!node ? (
        <div className="panel-loading">Loading note…</div>
      ) : (
        <div className="panel-scroll">
          {error && (
            <div className="panel-error" role="alert">
              <span>{error}</span>
              <button className="icon-button small" onClick={() => setError(null)} aria-label="Dismiss error">
                <X size={14} />
              </button>
            </div>
          )}

          <section className="panel-section title-section">
            <h2 className="panel-title">{node.title}</h2>
            <div className="node-id" title="Node id">
              {node.id}
            </div>
            <div className="meta-row">
              <span className="meta-label">Tags</span>
              {tagsOpen ? (
                <form className="quick-actions" onSubmit={handleSaveTags}>
                  <input
                    value={tagsInput}
                    onChange={(event) => setTagsInput(event.target.value)}
                    aria-label="Tags"
                    placeholder="work, urgent"
                    disabled={busy}
                    autoFocus
                  />
                  <button type="submit" className="button primary small" disabled={busy}>
                    Save
                  </button>
                  <button
                    type="button"
                    className="button secondary small"
                    onClick={() => setTagsOpen(false)}
                    disabled={busy}
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <span>
                    {node.tags.length === 0
                      ? "None"
                      : node.tags.map((tag) => (
                          <span key={tag} className="draft-chip">
                            {tag}
                          </span>
                        ))}
                  </span>
                  <button
                    type="button"
                    className="button secondary small"
                    onClick={() => {
                      setTagsInput(node.tags.join(", "));
                      setTagsOpen(true);
                    }}
                    disabled={busy}
                  >
                    Edit tags
                  </button>
                </>
              )}
            </div>
            {node.draft && (
              <div className="quick-actions" role="group" aria-label="Draft review">
                <span className="muted small-text">Draft ready for review.</span>
                <button
                  type="button"
                  className="button primary small"
                  onClick={handleAcceptDraft}
                  disabled={busy}
                >
                  Accept draft
                </button>
                <button
                  type="button"
                  className="button danger small"
                  onClick={handleDiscardDraft}
                  disabled={busy}
                >
                  Discard draft
                </button>
              </div>
            )}
            <div className="quick-actions">
              <button
                className="button secondary small"
                onClick={() => onEditNote(node.id)}
              >
                <Pencil size={14} /> Edit note
              </button>
              <button
                className="button secondary small"
                onClick={() => setChildOpen((open) => !open)}
                aria-expanded={childOpen}
              >
                <Plus size={14} /> Add child
              </button>
              <button
                className="button secondary small"
                onClick={() => onStartLink(node.id)}
                disabled={busy}
              >
                <Link2 size={14} /> Link
              </button>
              {node.type === "question" && node.status !== "answered" && (
                <button
                  className="button secondary small"
                  onClick={() => setAnswerOpen((open) => !open)}
                  aria-expanded={answerOpen}
                >
                  <Check size={14} /> Answer
                </button>
              )}
              <button className="button secondary small" onClick={handlePark} disabled={busy}>
                <Pause size={14} /> {node.status === "parked" ? "Resume" : "Park"}
              </button>
              {node.status !== "committed" && node.status !== "rejected" && (
                <button
                  className="button secondary small"
                  onClick={() => handleStatusChange("committed")}
                  disabled={busy}
                >
                  Commit
                </button>
              )}
              {node.status !== "rejected" && (
                <button
                  className="button secondary small danger-text"
                  onClick={() => setRejectOpen((open) => !open)}
                  aria-expanded={rejectOpen}
                >
                  <Ban size={14} /> Reject
                </button>
              )}
              <button
                className="button secondary small danger-text"
                onClick={() => setConfirmDelete(true)}
                disabled={busy || hasChildren || isCenter}
                title={
                  isCenter
                    ? "The center idea cannot be deleted"
                    : hasChildren
                      ? "Only childless nodes can be deleted"
                      : "Delete this node"
                }
              >
                <Trash2 size={14} /> Delete
              </button>
            </div>
          </section>

          {(childOpen || rejectOpen || confirmDelete || answerOpen) && (
            <section className="panel-section">
              {answerOpen && node.type === "question" && node.status !== "answered" && (
                <form className="subform" onSubmit={handleAnswer}>
                  <div className="subform-title">Answer question</div>
                  <label className="meta-field">
                    <span className="meta-label">Answer</span>
                    <textarea
                      value={answer}
                      onChange={(event) => setAnswer(event.target.value)}
                      placeholder="Write the settled answer…"
                      rows={3}
                      aria-label="Answer"
                      disabled={busy}
                      autoFocus
                    />
                  </label>
                  <div className="subform-actions">
                    <button
                      type="button"
                      className="button secondary small"
                      onClick={() => setAnswerOpen(false)}
                      disabled={busy}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="button primary small" disabled={busy}>
                      <Check size={14} /> Answer question
                    </button>
                  </div>
                </form>
              )}

              {childOpen && (
                <form className="subform" onSubmit={handleAddChild}>
                  <div className="subform-title">New child node</div>
                  <div className="meta-grid">
                    <label className="meta-field">
                      <span className="meta-label">Type</span>
                      <select
                        value={childType}
                        onChange={(event) => setChildType(event.target.value as NodeType)}
                        disabled={busy}
                      >
                        {NODE_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="meta-field">
                      <span className="meta-label">Title</span>
                      <input
                        value={childTitle}
                        onChange={(event) => setChildTitle(event.target.value)}
                        placeholder="One-line concept"
                        maxLength={200}
                        disabled={busy}
                      />
                    </label>
                  </div>
                  <label className="meta-field">
                    <span className="meta-label">Note (optional)</span>
                    <textarea
                      value={childBody}
                      onChange={(event) => setChildBody(event.target.value)}
                      rows={2}
                      placeholder="Short markdown note…"
                      disabled={busy}
                    />
                  </label>
                  <div className="subform-actions">
                    <button
                      type="button"
                      className="button secondary small"
                      onClick={() => setChildOpen(false)}
                      disabled={busy}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="button primary small" disabled={busy}>
                      Add child
                    </button>
                  </div>
                </form>
              )}

              {rejectOpen && (
                <form className="subform" onSubmit={handleReject}>
                  <div className="subform-title">Reject node</div>
                  <label className="meta-field">
                    <span className="meta-label">Reason (required)</span>
                    <textarea
                      value={rejectReason}
                      onChange={(event) => setRejectReason(event.target.value)}
                      rows={2}
                      placeholder="Why is this branch dead?"
                      aria-required="true"
                      disabled={busy}
                      autoFocus
                    />
                  </label>
                  <div className="subform-actions">
                    <button
                      type="button"
                      className="button secondary small"
                      onClick={() => setRejectOpen(false)}
                      disabled={busy}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="button danger small" disabled={busy}>
                      Reject node
                    </button>
                  </div>
                </form>
              )}

              {confirmDelete && (
                <div className="subform danger-subform">
                  <div className="subform-title">Delete this node?</div>
                  <p className="muted small-text">This removes the markdown file. It cannot be undone in the app.</p>
                  <div className="subform-actions">
                    <button
                      type="button"
                      className="button secondary small"
                      onClick={() => setConfirmDelete(false)}
                      disabled={busy}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="button danger small"
                      onClick={() => {
                        setConfirmDelete(false);
                        handleDelete();
                      }}
                      disabled={busy}
                    >
                      Delete node
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          <section className="panel-section">
            <div className="panel-section-head">
              <h3>Think</h3>
            </div>
            <div className="quick-actions" role="group" aria-label="Think">
              {movesFor("node", node.type).map((move) => (
                <button
                  key={move.id}
                  type="button"
                  className="button secondary small"
                  onClick={() => onThinkingMove(move.id)}
                  disabled={busy || !node.title.trim() || !node.type}
                >
                  {move.label}
                </button>
              ))}
            </div>
          </section>

          <section className="panel-section">
            <div className="panel-section-head">
              <h3>Type</h3>
            </div>
            <div className="type-picker" role="group" aria-label="Node type">
              {NODE_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  className={`type-button${node.type === type ? " is-active" : ""}`}
                  aria-pressed={node.type === type}
                  onClick={() => handleTypeChange(type)}
                  disabled={busy}
                >
                  <NodeTypeIcon type={type} size={14} />
                  <span>{type}</span>
                </button>
              ))}
            </div>
            <div className="meta-row">
              <span className="meta-label">Parent</span>
              {node.parent ? (
                parentNode ? (
                  <button className="link-button" onClick={() => onSelectNode(node.parent)}>
                    {parentNode.title}
                  </button>
                ) : (
                  <span className="muted">Missing ({node.parent})</span>
                )
              ) : (
                <span className="muted">None — center idea</span>
              )}
            </div>
            {node.status === "rejected" && node.rejected_reason && (
              <div className="meta-row">
                <span className="meta-label">Rejected because</span>
                <span>{node.rejected_reason}</span>
              </div>
            )}
          </section>

          <section className="panel-section">
            <div className="panel-section-head">
              <h3>Appearance</h3>
            </div>
            <div className="meta-grid">
              <label className="meta-field">
                <span className="meta-label">Color</span>
                <select
                  value={node.color}
                  onChange={(event) => handleColorChange(event.target.value as NodeColor)}
                  disabled={busy}
                >
                  {NODE_COLORS.map((color) => (
                    <option key={color} value={color}>
                      {color[0].toUpperCase() + color.slice(1)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="meta-field">
                <span className="meta-label">Icon</span>
                <select
                  value={node.icon}
                  onChange={(event) => handleIconChange(event.target.value as NodeIcon)}
                  disabled={busy}
                >
                  {NODE_ICONS.map((icon) => (
                    <option key={icon} value={icon}>
                      {icon[0].toUpperCase() + icon.slice(1)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          <section className="panel-section">
            <div className="panel-section-head">
              <h3>Note</h3>
            </div>
            <div
              className="markdown-frame note-preview"
              onClick={() => onEditNote(node.id)}
              title="Edit note"
            >
              <MarkdownView source={node.body} />
            </div>
            {node.draft && <p className="form-hint">Draft — saving the note clears the draft mark.</p>}
          </section>

          <section className="panel-section">
            <div className="panel-section-head">
              <h3>Links</h3>
              <span className="section-count">{node.edges.length + incoming.length}</span>
            </div>
            {node.edges.length === 0 && incoming.length === 0 && (
              <p className="muted small-text">No cross-links yet.</p>
            )}
            {node.edges.length > 0 && (
              <ul className="link-list">
                {node.edges.map((edge) => {
                  const target = nodesById.get(edge.to);
                  return (
                    <li key={`${edge.to}-${edge.rel}`} className="link-item">
                      <span className="link-rel">{edge.rel}</span>
                      <button
                        className="link-button link-target"
                        onClick={() => onSelectNode(edge.to)}
                        title={target?.title ?? edge.to}
                      >
                        {target?.title ?? edge.to}
                      </button>
                      <button
                        className="icon-button small"
                        onClick={() => handleUnlink(node.id, edge.to, edge.rel)}
                        disabled={busy}
                        aria-label={`Remove link ${edge.rel} to ${target?.title ?? edge.to}`}
                        title="Remove link"
                      >
                        <Unlink size={14} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {incoming.length > 0 && (
              <>
                <div className="links-subhead">Linked from</div>
                <ul className="link-list">
                  {incoming.map((item) => (
                    <li key={`${item.sourceId}-${item.rel}`} className="link-item">
                      <span className="link-rel">{item.rel}</span>
                      <button
                        className="link-button link-target"
                        onClick={() => onSelectNode(item.sourceId)}
                        title={item.sourceTitle}
                      >
                        {item.sourceTitle}
                      </button>
                      <button
                        className="icon-button small"
                        onClick={() => handleUnlink(item.sourceId, node.id, item.rel)}
                        disabled={busy}
                        aria-label={`Remove link ${item.rel} from ${item.sourceTitle}`}
                        title="Remove link"
                      >
                        <Unlink size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          {related.length > 0 && (
            <section className="panel-section">
              <div className="panel-section-head">
                <h3>Related ideas</h3>
                <span className="section-count">{related.length}</span>
              </div>
              <ul className="link-list">
                {related.map((item) => (
                  <li key={`${item.map_id}-${item.id}`} className="link-item">
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => onOpenRelated?.(item.map_id, item.id)}
                      title={item.snippet || item.title}
                    >
                      {item.title}{" "}
                      <span className="muted small-text">{item.map_title}</span>{" "}
                      <span className="count-badge" title={`Score ${item.score}`}>
                        {item.score}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </aside>
  );
}
