import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  Ban,
  Check,
  Link2,
  Pause,
  Pencil,
  Plus,
  Save,
  Trash2,
  Unlink,
  X,
} from "lucide-react";
import { api, errorMessage } from "../api";
import {
  LINK_RELS,
  NODE_STATUSES,
  NODE_TYPES,
  type LinkRel,
  type MapRecord,
  type NodeRecord,
  type NodeStatus,
  type NodeType,
} from "../types";
import { MarkdownEditor } from "./MarkdownEditor";
import { MarkdownView } from "./MarkdownView";
import { NodeTypeIcon } from "./NodeTypeIcon";

interface SidePanelProps {
  map: MapRecord;
  nodeId: string;
  node: NodeRecord | null;
  onClose: () => void;
  onSelectNode: (nodeId: string | null) => void;
  onChanged: () => void;
  onError: (message: string) => void;
}

export function SidePanel({
  map,
  nodeId,
  node,
  onClose,
  onSelectNode,
  onChanged,
  onError,
}: SidePanelProps) {
  const [base, setBase] = useState<{ title: string; body: string } | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [childOpen, setChildOpen] = useState(false);
  const [childType, setChildType] = useState<NodeType>("concept");
  const [childTitle, setChildTitle] = useState("");
  const [childBody, setChildBody] = useState("");

  const [linkTarget, setLinkTarget] = useState("");
  const [linkRel, setLinkRel] = useState<LinkRel>("leads-to");

  const [answer, setAnswer] = useState("");
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!node) return;
    if (!base) {
      setTitle(node.title);
      setBody(node.body);
      setBase({ title: node.title, body: node.body });
      return;
    }
    const clean = title === base.title && body === base.body;
    if (!editing && clean && (node.title !== base.title || node.body !== base.body)) {
      setTitle(node.title);
      setBody(node.body);
      setBase({ title: node.title, body: node.body });
    }
  }, [node, base, title, body, editing]);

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
  const otherNodes = useMemo(
    () => map.nodes.filter((item) => item.id !== nodeId),
    [map.nodes, nodeId],
  );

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

  function handleSave() {
    if (!node) return;
    if (!title.trim()) {
      setError("Title must not be empty.");
      return;
    }
    run(async () => {
      const updated = await api.patchNode(node.id, {
        title: title.trim(),
        body,
        draft: false,
      });
      setTitle(updated.title);
      setBody(updated.body);
      setBase({ title: updated.title, body: updated.body });
      setEditing(false);
      onChanged();
    }, "Could not save note").catch(() => undefined);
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
      setTitle(updated.title);
      setBody(updated.body);
      setBase({ title: updated.title, body: updated.body });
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

  function handleAddLink(event: FormEvent) {
    event.preventDefault();
    if (!node) return;
    if (!linkTarget) {
      setError("Pick a node to link to.");
      return;
    }
    run(async () => {
      await api.linkNodes(node.id, linkTarget, linkRel);
      setLinkTarget("");
      onChanged();
    }, "Could not add cross-link").catch(() => undefined);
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

  const statusOptions = NODE_STATUSES.filter((status) => status !== "rejected");

  return (
    <aside className="side-panel" aria-label="Node details">
      <div className="panel-header">
        <div className="panel-header-label">
          {node ? (
            <>
              <span className={`panel-type-icon type-${node.type}`}>
                <NodeTypeIcon type={node.type} size={16} />
              </span>
              <span>{node.type}</span>
              <span className={`status-badge status-badge-${node.status}`}>{node.status}</span>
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
            {editing ? (
              <label className="field">
                <span className="field-label">Title</span>
                <input
                  className="node-title-input"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  maxLength={200}
                  autoFocus
                />
              </label>
            ) : (
              <h2 className="panel-title">{title}</h2>
            )}
            <div className="node-id" title="Node id">
              {node.id}
            </div>
          </section>

          <section className="panel-section">
            <div className="panel-section-head">
              <h3>Note</h3>
              {editing ? (
                <div className="panel-inline-actions">
                  <button
                    className="button secondary small"
                    onClick={() => {
                      if (base) {
                        setTitle(base.title);
                        setBody(base.body);
                      }
                      setEditing(false);
                      setError(null);
                    }}
                    disabled={busy}
                  >
                    Cancel
                  </button>
                  <button className="button primary small" onClick={handleSave} disabled={busy}>
                    <Save size={14} /> {busy ? "Saving…" : "Save changes"}
                  </button>
                </div>
              ) : (
                <button
                  className="button secondary small"
                  onClick={() => {
                    setEditing(true);
                    setError(null);
                  }}
                >
                  <Pencil size={14} /> Edit note
                </button>
              )}
            </div>
            {editing ? (
              <div className="editor-frame">
                <MarkdownEditor value={body} onChange={setBody} ariaLabel={`Markdown note for ${node.title}`} />
              </div>
            ) : (
              <div className="markdown-frame">
                <MarkdownView source={body} />
              </div>
            )}
            {editing && node.draft && (
              <p className="form-hint">Saving will clear this node's draft mark.</p>
            )}
          </section>

          <section className="panel-section">
            <div className="panel-section-head">
              <h3>Details</h3>
            </div>
            <div className="meta-grid">
              <label className="meta-field">
                <span className="meta-label">Type</span>
                <select
                  value={node.type}
                  onChange={(event) => handleTypeChange(event.target.value as NodeType)}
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
                <span className="meta-label">Status</span>
                <select
                  value={node.status === "rejected" ? "rejected" : node.status}
                  onChange={(event) => handleStatusChange(event.target.value as NodeStatus)}
                  disabled={busy}
                >
                  {node.status === "rejected" && <option value="rejected">rejected</option>}
                  {statusOptions.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </label>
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
            <form className="link-form" onSubmit={handleAddLink}>
              <select
                aria-label="Link to node"
                value={linkTarget}
                onChange={(event) => setLinkTarget(event.target.value)}
                disabled={otherNodes.length === 0 || busy}
              >
                <option value="">
                  {otherNodes.length === 0 ? "No other nodes" : "Link to…"}
                </option>
                {otherNodes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title} ({item.type})
                  </option>
                ))}
              </select>
              <select
                aria-label="Link relation"
                value={linkRel}
                onChange={(event) => setLinkRel(event.target.value as LinkRel)}
                disabled={busy}
              >
                {LINK_RELS.map((rel) => (
                  <option key={rel} value={rel}>
                    {rel}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="button secondary small"
                disabled={busy || otherNodes.length === 0 || !linkTarget}
              >
                <Link2 size={14} /> Add link
              </button>
            </form>
          </section>

          {node.type === "question" && node.status !== "answered" && (
            <section className="panel-section">
              <div className="panel-section-head">
                <h3>Answer question</h3>
              </div>
              <form className="stack-form" onSubmit={handleAnswer}>
                <textarea
                  value={answer}
                  onChange={(event) => setAnswer(event.target.value)}
                  placeholder="Write the settled answer…"
                  rows={3}
                  aria-label="Answer"
                />
                <button type="submit" className="button primary small" disabled={busy}>
                  <Check size={14} /> Answer question
                </button>
              </form>
            </section>
          )}

          <section className="panel-section actions-section">
            <div className="panel-section-head">
              <h3>Actions</h3>
            </div>
            <div className="action-buttons">
              <button
                className="button secondary small"
                onClick={() => setChildOpen((open) => !open)}
                aria-expanded={childOpen}
              >
                <Plus size={14} /> Add child
              </button>
              <button className="button secondary small" onClick={handlePark} disabled={busy}>
                <Pause size={14} /> {node.status === "parked" ? "Resume" : "Park"}
              </button>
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
        </div>
      )}
    </aside>
  );
}
