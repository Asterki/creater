import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowLeft,
  Bot,
  Ghost,
  GitFork,
  History,
  Lightbulb,
  ListTree,
  LoaderCircle,
  MonitorPlay,
  Package,
  Plus,
  Redo2,
  RefreshCw,
  Sparkles,
  Split,
  Undo2,
  X,
} from "lucide-react";
import { api, errorMessage } from "../api";
import { isMainIdea } from "../lib/canvasPhysics";
import { LINK_REL_LABELS } from "../lib/links";
import {
  buildThinkingPrompt,
  movesFor,
  type ThinkingMoveContext,
  type ThinkingMoveId,
} from "../lib/thinkingMoves";
import type { Theme } from "../theme";
import {
  LINK_RELS,
  MAP_STATUSES,
  type LinkRel,
  type MapRecord,
  type MapStatus,
  type NodeRecord,
  type NodeStatus,
} from "../types";
import { DecisionsDialog } from "./DecisionsDialog";
import { ConfirmDialog } from "./Dialog";
import { GraphCanvas } from "./GraphCanvas";
import { HermesDock } from "./HermesDock";
import { HistoryDialog } from "./HistoryDialog";
import { MapHealthDialog } from "./MapHealthDialog";
import { MapOutline, hiddenDescendantIds } from "./MapOutline";
import { MarkdownView } from "./MarkdownView";
import { NoteEditorPage } from "./NoteEditorPage";
import { PackageDialog } from "./PackageDialog";
import { SidePanel } from "./SidePanel";
import { SynthesisDialog } from "./SynthesisDialog";
import { ThemeToggle } from "./ThemeToggle";

interface ProjectModeProps {
  mapId: string;
  initialNodeId?: string;
  eventTick: number;
  onExit: () => void;
  onOpenMap: (mapId: string, focusNodeId?: string) => void;
  theme: Theme;
  onToggleTheme: () => void;
}

interface ToastState {
  message: string;
  kind: "info" | "error" | "success";
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return Boolean(
    target.isContentEditable ||
      target.getAttribute("contenteditable") === "true" ||
      target.closest("[contenteditable='true']"),
  );
}

function hasOpenDialog(): boolean {
  return Boolean(
    document.querySelector(
      '[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]',
    ),
  );
}

export function ProjectMode({
  mapId,
  initialNodeId,
  eventTick,
  onExit,
  onOpenMap,
  theme,
  onToggleTheme,
}: ProjectModeProps) {
  const [mapData, setMapData] = useState<MapRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [localTick, setLocalTick] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const selectedIdRef = useRef<string | null>(null);
  const selectedIdsRef = useRef<Set<string>>(new Set());
  const [presentation, setPresentation] = useState(false);
  const presentationButtonRef = useRef<HTMLButtonElement | null>(null);
  const exitPresentationRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const presentedRef = useRef(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [nodeDetail, setNodeDetail] = useState<NodeRecord | null>(null);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [linkSourceId, setLinkSourceId] = useState<string | null>(null);
  const [pendingLink, setPendingLink] = useState<{ from: string; to: string } | null>(null);
  const editorFlushRef = useRef<(() => Promise<boolean>) | null>(null);
  const initialSelectionHandledRef = useRef(false);
  const exitInFlightRef = useRef(false);
  const linkCreatingRef = useRef(false);
  const [isWideViewport, setIsWideViewport] = useState(window.innerWidth > 720);
  const [graveyard, setGraveyard] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [emptyFormOpen, setEmptyFormOpen] = useState(false);
  const [emptyTitle, setEmptyTitle] = useState("");
  const [emptyNote, setEmptyNote] = useState("");
  const [creatingFirst, setCreatingFirst] = useState(false);
  const [hermesOpen, setHermesOpen] = useState(false);
  const hermesInitializedRef = useRef(false);
  const [promptRequest, setPromptRequest] = useState<{ id: number; text: string } | null>(null);
  const promptIdRef = useRef(0);
  const [thinkMenuOpen, setThinkMenuOpen] = useState(false);
  const thinkMenuRef = useRef<HTMLDivElement | null>(null);
  const [packaging, setPackaging] = useState(false);
  const [forking, setForking] = useState(false);
  const forkInFlightRef = useRef(false);
  const [packageResult, setPackageResult] = useState<{ path: string; text: string } | null>(null);
  const [healthOpen, setHealthOpen] = useState(false);
  const [decisionsOpen, setDecisionsOpen] = useState(false);
  const [synthesizeOpen, setSynthesizeOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  selectedIdRef.current = selectedId;
  selectedIdsRef.current = selectedIds;

  const centerRootId =
    mapData?.nodes.find((node) => node.parent === null && node.type === "idea")?.id ??
    mapData?.nodes.find((node) => node.parent === null)?.id ??
    null;
  const detailTargetId = selectedId ?? (presentation ? centerRootId : null);

  const refresh = useCallback(() => setLocalTick((tick) => tick + 1), []);

  const openPresentation = useCallback(() => {
    const active = document.activeElement;
    previousFocusRef.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
    presentedRef.current = true;
    setPresentation(true);
  }, []);

  const showToast = useCallback((message: string, kind: ToastState["kind"] = "info") => {
    setToast({ message, kind });
  }, []);

  const handleUndo = useCallback(async () => {
    if (!mapData) return;
    try {
      await api.undoMap(mapId);
      refresh();
    } catch (error) {
      showToast(errorMessage(error), "error");
    }
  }, [mapId, mapData, refresh, showToast]);

  const handleRedo = useCallback(async () => {
    if (!mapData) return;
    try {
      await api.redoMap(mapId);
      refresh();
    } catch (error) {
      showToast(errorMessage(error), "error");
    }
  }, [mapId, mapData, refresh, showToast]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(
      () => setToast(null),
      toast.kind === "error" ? 7000 : 4000,
    );
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    let cancelled = false;
    api
      .getMap(mapId)
      .then((data) => {
        if (cancelled) return;
        setMapData(data);
        setLoadError(null);
        if (!hermesInitializedRef.current) {
          hermesInitializedRef.current = true;
          setHermesOpen(data.nodes.length === 0);
        }
      })
      .catch((error) => {
        if (cancelled) return;
        setLoadError(errorMessage(error));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mapId, eventTick, localTick]);

  useEffect(() => {
    if (!detailTargetId) {
      setNodeDetail(null);
      return;
    }
    let cancelled = false;
    api
      .getNode(detailTargetId)
      .then((data) => {
        if (!cancelled) setNodeDetail(data);
      })
      .catch((error) => {
        if (cancelled) return;
        const message = errorMessage(error);
        if (message.startsWith("node not found")) {
          setNodeDetail(null);
          if (selectedId) {
            const next = new Set(selectedIdsRef.current);
            next.delete(selectedId);
            const remaining = Array.from(next);
            const nextPrimary = remaining.length ? remaining[remaining.length - 1] : null;
            selectedIdsRef.current = next;
            selectedIdRef.current = nextPrimary;
            setSelectedIds(next);
            setSelectedId(nextPrimary);
          }
        } else {
          showToast(`Could not load node: ${message}`, "error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [detailTargetId, selectedId, eventTick, localTick, showToast]);

  useEffect(() => {
    const onPopState = () => {
      const flush = editorFlushRef.current;
      if (!flush) {
        onExit();
        return;
      }
      void (async () => {
        const ok = await flush();
        if (ok) onExit();
        else window.history.pushState({ createrProject: true }, "");
      })();
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [onExit]);

  const applySelection = useCallback((nextIds: Set<string>, nextPrimary: string | null) => {
    const previousPrimary = selectedIdRef.current;
    selectedIdsRef.current = nextIds;
    selectedIdRef.current = nextPrimary;
    setSelectedIds(nextIds);
    setSelectedId(nextPrimary);
    if (previousPrimary !== nextPrimary) setNodeDetail(null);
  }, []);

  const selectNode = useCallback(
    (id: string | null) => {
      applySelection(id ? new Set([id]) : new Set(), id);
      setNodeDetail(null);
      setLinkSourceId(null);
      setPendingLink(null);
    },
    [applySelection],
  );

  const toggleSelect = useCallback(
    (nodeId: string) => {
      const next = new Set(selectedIdsRef.current);
      let nextPrimary: string | null;
      if (next.has(nodeId)) {
        next.delete(nodeId);
        const remaining = Array.from(next);
        nextPrimary = remaining.length ? remaining[remaining.length - 1] : null;
      } else {
        next.add(nodeId);
        nextPrimary = nodeId;
      }
      applySelection(next, nextPrimary);
      setLinkSourceId(null);
      setPendingLink(null);
    },
    [applySelection],
  );

  const clearSelection = useCallback(() => {
    applySelection(new Set(), null);
    setLinkSourceId(null);
    setPendingLink(null);
  }, [applySelection]);

  const toggleCollapse = useCallback((nodeId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  }, []);

  useEffect(() => {
    setCollapsedIds(new Set());
  }, [mapId]);

  const handleOpenRelated = useCallback(
    (targetMapId: string, targetNodeId: string) => {
      if (targetMapId === mapId) {
        selectNode(targetNodeId);
      } else {
        onOpenMap(targetMapId, targetNodeId);
      }
    },
    [mapId, onOpenMap, selectNode],
  );

  useEffect(() => {
    if (!mapData || initialSelectionHandledRef.current) return;
    initialSelectionHandledRef.current = true;
    if (!initialNodeId) return;
    const target = mapData.nodes.find(
      (node) => node.id === initialNodeId && node.status !== "rejected",
    );
    if (target) selectNode(target.id);
  }, [mapData, initialNodeId, selectNode]);

  useEffect(() => {
    if (!mapData) return;
    const byId = new Map(mapData.nodes.map((node) => [node.id, node]));
    const hidden =
      collapsedIds.size > 0 ? hiddenDescendantIds(mapData.nodes, collapsedIds) : new Set<string>();
    const isAvailable = (id: string) => {
      const node = byId.get(id);
      if (!node) return false;
      if (hidden.has(id)) return false;
      if (!graveyard && node.status === "rejected") return false;
      return true;
    };
    const previous = selectedIdsRef.current;
    const next = new Set<string>();
    for (const id of previous) {
      if (isAvailable(id)) next.add(id);
    }
    const currentPrimary = selectedIdRef.current;
    let nextPrimary = currentPrimary;
    if (currentPrimary && isAvailable(currentPrimary)) {
      next.add(currentPrimary);
    } else if (currentPrimary) {
      let resolved: string | null = null;
      if (hidden.has(currentPrimary) && byId.has(currentPrimary)) {
        const seen = new Set<string>([currentPrimary]);
        let candidate = byId.get(currentPrimary)?.parent ?? null;
        while (candidate && !seen.has(candidate)) {
          seen.add(candidate);
          if (isAvailable(candidate)) {
            resolved = candidate;
            break;
          }
          candidate = byId.get(candidate)?.parent ?? null;
        }
      }
      if (resolved) {
        next.add(resolved);
        nextPrimary = resolved;
      } else {
        const remaining = Array.from(next);
        nextPrimary = remaining.length ? remaining[remaining.length - 1] : null;
      }
    }
    const unchanged =
      next.size === previous.size &&
      [...next].every((id) => previous.has(id)) &&
      nextPrimary === currentPrimary;
    if (!unchanged) applySelection(next, nextPrimary);
  }, [mapData, collapsedIds, graveyard, applySelection]);

  useEffect(() => {
    if (!mapData || collapsedIds.size === 0) return;
    const hidden = hiddenDescendantIds(mapData.nodes, collapsedIds);
    if (linkSourceId && hidden.has(linkSourceId)) setLinkSourceId(null);
    if (pendingLink && (hidden.has(pendingLink.from) || hidden.has(pendingLink.to))) {
      setPendingLink(null);
    }
  }, [mapData, collapsedIds, linkSourceId, pendingLink]);

  const registerEditorFlush = useCallback(
    (flush: (() => Promise<boolean>) | null) => {
      editorFlushRef.current = flush;
    },
    [],
  );

  const guardExit = useCallback(async () => {
    if (exitInFlightRef.current) return;
    exitInFlightRef.current = true;
    try {
      const flush = editorFlushRef.current;
      if (flush) {
        const ok = await flush();
        if (!ok) return;
      }
      onExit();
    } finally {
      exitInFlightRef.current = false;
    }
  }, [onExit]);


  async function handleStatusChange(next: MapStatus) {
    try {
      await api.patchMap(mapId, { status: next });
      refresh();
    } catch (error) {
      showToast(`Could not change map status: ${errorMessage(error)}`, "error");
    }
  }

  async function handlePackage() {
    setPackaging(true);
    try {
      const result = await api.packageMap(mapId);
      setPackageResult(result);
    } catch (error) {
      showToast(`Could not package map: ${errorMessage(error)}`, "error");
    } finally {
      setPackaging(false);
    }
  }

  async function handleFork() {
    if (forkInFlightRef.current) return;
    forkInFlightRef.current = true;
    setForking(true);
    try {
      const fork = await api.forkMap(mapId);
      onOpenMap(fork.id);
    } catch (error) {
      showToast(`Could not fork map: ${errorMessage(error)}`, "error");
    } finally {
      forkInFlightRef.current = false;
      setForking(false);
    }
  }

  const rejectedCount = mapData
    ? mapData.nodes.filter((node) => node.status === "rejected").length
    : 0;
  const packageEnabled = mapData?.status === "committed";

  useEffect(() => {
    const onResize = () => setIsWideViewport(window.innerWidth > 720);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const panelInset = selectedId && isWideViewport ? 420 : 0;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (presentation) {
        setPresentation(false);
      } else if (pendingLink) {
        setPendingLink(null);
      } else if (linkSourceId) {
        setLinkSourceId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingLink, linkSourceId, presentation]);

  const shortcutBlocked = Boolean(
    editingNodeId ||
      healthOpen ||
      decisionsOpen ||
      synthesizeOpen ||
      historyOpen ||
      packageResult ||
      confirmBulkDelete,
  );

  useEffect(() => {
    if (presentation) {
      exitPresentationRef.current?.focus();
      return;
    }
    if (!presentedRef.current) return;
    presentedRef.current = false;
    const previous = previousFocusRef.current;
    previousFocusRef.current = null;
    if (previous && previous.isConnected) previous.focus();
    else presentationButtonRef.current?.focus();
  }, [presentation]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== "p") return;
      if (!mapData) return;
      if (isTypingTarget(event.target)) return;
      if (shortcutBlocked || hasOpenDialog()) return;
      event.preventDefault();
      if (presentation) setPresentation(false);
      else openPresentation();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mapData, presentation, shortcutBlocked, openPresentation]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== "o") return;
      if (!mapData || presentation) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        if (
          target.isContentEditable ||
          target.getAttribute("contenteditable") === "true" ||
          target.closest("[contenteditable='true']")
        ) {
          return;
        }
      }
      if (
        shortcutBlocked ||
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]',
        )
      ) {
        return;
      }
      event.preventDefault();
      setOutlineOpen((open) => !open);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mapData, presentation, shortcutBlocked]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      if (event.key.toLowerCase() !== "z") return;
      if (editingNodeId) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        if (
          target.isContentEditable ||
          target.getAttribute("contenteditable") === "true" ||
          target.closest("[contenteditable='true']")
        ) {
          return;
        }
      }
      event.preventDefault();
      if (event.shiftKey) {
        void handleRedo();
      } else {
        void handleUndo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingNodeId, handleUndo, handleRedo]);

  useEffect(() => {
    if (!thinkMenuOpen) return;
    const onMouseDown = (event: MouseEvent) => {
      if (thinkMenuRef.current && !thinkMenuRef.current.contains(event.target as Node)) {
        setThinkMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setThinkMenuOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [thinkMenuOpen]);

  function handleThinkingMove(moveId: ThinkingMoveId) {
    if (!mapData) return;
    const isMapMove = movesFor("map").some((move) => move.id === moveId);
    const context: ThinkingMoveContext = isMapMove
      ? { mapTitle: mapData.title }
      : {
          mapTitle: mapData.title,
          nodeId: selectedId ?? undefined,
          nodeTitle: nodeDetail?.title,
          nodeType: nodeDetail?.type,
        };
    const text = buildThinkingPrompt(moveId, context);
    promptIdRef.current += 1;
    setPromptRequest({ id: promptIdRef.current, text });
    setHermesOpen(true);
    setThinkMenuOpen(false);
  }

  function handleLinkTarget(targetId: string) {
    if (!linkSourceId) return;
    if (targetId === linkSourceId) {
      showToast("A node cannot link to itself.", "error");
      return;
    }
    setPendingLink({ from: linkSourceId, to: targetId });
    setLinkSourceId(null);
  }

  async function handleCreateLink(rel: LinkRel) {
    if (!pendingLink || linkCreatingRef.current) return;
    linkCreatingRef.current = true;
    const link = pendingLink;
    try {
      await api.linkNodes(link.from, link.to, rel);
      setPendingLink(null);
      refresh();
    } catch (error) {
      showToast(`Could not add link: ${errorMessage(error)}`, "error");
    } finally {
      linkCreatingRef.current = false;
    }
  }

  async function handleCreateFirstIdea(event: React.FormEvent) {
    event.preventDefault();
    if (!emptyTitle.trim()) {
      showToast("Give the first idea a title.", "error");
      return;
    }
    setCreatingFirst(true);
    try {
      const created = await api.addNode(mapId, {
        type: "idea",
        title: emptyTitle.trim(),
        body: emptyNote,
        parent: null,
        draft: false,
      });
      setEmptyTitle("");
      setEmptyNote("");
      setEmptyFormOpen(false);
      refresh();
      selectNode(created.id);
    } catch (error) {
      showToast(`Could not add the idea: ${errorMessage(error)}`, "error");
    } finally {
      setCreatingFirst(false);
    }
  }

  async function handleBulkStatus(status: NodeStatus) {
    if (!mapData || bulkBusy) return;
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const byId = new Map(mapData.nodes.map((node) => [node.id, node]));
    const attempted: string[] = [];
    const skipped: string[] = [];
    for (const id of ids) {
      if (byId.has(id)) attempted.push(id);
      else skipped.push(id);
    }
    setBulkBusy(true);
    try {
      const results = await Promise.allSettled(
        attempted.map((id) => api.patchNode(id, { status })),
      );
      const applied: string[] = [];
      const failed: string[] = [];
      let firstError = "";
      results.forEach((result, index) => {
        if (result.status === "fulfilled") {
          applied.push(attempted[index]);
        } else {
          failed.push(attempted[index]);
          if (!firstError) firstError = errorMessage(result.reason);
        }
      });
      if (applied.length > 0) refresh();
      const keep = new Set([...failed, ...skipped]);
      const kept = Array.from(keep);
      const currentPrimary = selectedIdRef.current;
      const nextPrimary =
        currentPrimary && keep.has(currentPrimary)
          ? currentPrimary
          : (kept[kept.length - 1] ?? null);
      applySelection(keep, nextPrimary);
      const detail = firstError ? ` (${firstError})` : "";
      showToast(
        `Bulk update: ${applied.length} applied, ${failed.length} failed, ${skipped.length} skipped.${detail}`,
        failed.length > 0 || skipped.length > 0 ? "error" : "success",
      );
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkDelete() {
    setConfirmBulkDelete(false);
    if (!mapData || bulkBusy) return;
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const parentIds = new Set(
      mapData.nodes
        .map((node) => node.parent)
        .filter((parent): parent is string => Boolean(parent)),
    );
    const attempted: string[] = [];
    const skipped: string[] = [];
    for (const id of ids) {
      const node = mapData.nodes.find((item) => item.id === id);
      if (!node || isMainIdea(node) || parentIds.has(id)) {
        skipped.push(id);
      } else {
        attempted.push(id);
      }
    }
    setBulkBusy(true);
    try {
      const results = await Promise.allSettled(
        attempted.map((id) => api.deleteNode(id)),
      );
      const deleted: string[] = [];
      const failed: string[] = [];
      let firstError = "";
      results.forEach((result, index) => {
        if (result.status === "fulfilled") {
          deleted.push(attempted[index]);
        } else {
          failed.push(attempted[index]);
          if (!firstError) firstError = errorMessage(result.reason);
        }
      });
      if (deleted.length > 0) refresh();
      const keep = new Set([...failed, ...skipped]);
      const kept = Array.from(keep);
      const currentPrimary = selectedIdRef.current;
      const nextPrimary =
        currentPrimary && keep.has(currentPrimary)
          ? currentPrimary
          : (kept[kept.length - 1] ?? null);
      applySelection(keep, nextPrimary);
      const detail = firstError ? ` (${firstError})` : "";
      showToast(
        `Bulk delete: ${deleted.length} deleted, ${failed.length} failed, ${skipped.length} skipped.${detail}`,
        failed.length > 0 || skipped.length > 0 ? "error" : "success",
      );
    } finally {
      setBulkBusy(false);
    }
  }

  const presentationTarget =
    detailTargetId && mapData
      ? (mapData.nodes.find((node) => node.id === detailTargetId) ?? null)
      : null;
  const presentationDetail =
    nodeDetail && nodeDetail.id === detailTargetId ? nodeDetail : null;
  const presentationTitle =
    presentationDetail?.title ?? presentationTarget?.title ?? "No node selected";

  return (
    <div className={`project-mode${presentation ? " is-presenting" : ""}`}>
      <header className="top-bar" hidden={presentation}>
        <button className="topbar-exit" onClick={() => void guardExit()}>
          <ArrowLeft size={16} /> All maps
        </button>
        <div className="topbar-title-block">
          <h1 className="topbar-title">{mapData?.title ?? "Opening map…"}</h1>
        </div>
        <div className="topbar-controls">
          <label className="topbar-status">
            <span className="sr-only">Map status</span>
            <select
              value={mapData?.status ?? "shaping"}
              onChange={(event) => handleStatusChange(event.target.value as MapStatus)}
              disabled={!mapData}
              aria-label="Map status"
            >
              {MAP_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </label>
          <button
            className={`topbar-button graveyard-toggle${graveyard ? " is-active" : ""}`}
            aria-pressed={graveyard}
            onClick={() => setGraveyard((value) => !value)}
            title={graveyard ? "Hide rejected nodes" : "Show rejected nodes"}
          >
            <Ghost size={15} />
            <span>Graveyard</span>
            {rejectedCount > 0 && <span className="count-badge">{rejectedCount}</span>}
          </button>
          <button
            className={`topbar-button outline-toggle${outlineOpen ? " is-active" : ""}`}
            aria-pressed={outlineOpen}
            onClick={() => setOutlineOpen((open) => !open)}
            disabled={!mapData}
            title={outlineOpen ? "Show graph" : "Show outline"}
          >
            <ListTree size={15} />
            <span>Outline</span>
          </button>
          <button
            className="topbar-button"
            onClick={() => setHealthOpen(true)}
            disabled={!mapData}
            title="Check map health"
          >
            <Activity size={15} />
            <span>Map health</span>
          </button>
          <button
            className="topbar-button"
            onClick={() => setDecisionsOpen(true)}
            disabled={!mapData}
            title="Review decisions"
          >
            <Split size={15} />
            <span>Decisions</span>
          </button>
          <button
            className="topbar-button"
            onClick={() => setSynthesizeOpen(true)}
            disabled={!mapData}
            title="Synthesize map"
          >
            <Sparkles size={15} />
            <span>Synthesize</span>
          </button>
          <button
            className="topbar-button package-button"
            onClick={handlePackage}
            disabled={!packageEnabled || packaging}
            title={
              packageEnabled
                ? "Compile the brief into packages/<map-id>.md"
                : "Commit the map before packaging"
            }
          >
            {packaging ? <LoaderCircle size={15} className="spin" /> : <Package size={15} />}
            <span>Package</span>
          </button>
          <button
            className="topbar-button"
            onClick={() => void handleFork()}
            disabled={!mapData || forking}
            title="Fork this map"
          >
            {forking ? <LoaderCircle size={15} className="spin" /> : <GitFork size={15} />}
            <span>Fork</span>
          </button>
          <button
            className="topbar-button"
            onClick={() => setHistoryOpen(true)}
            disabled={!mapData}
            title="Map history"
          >
            <History size={15} />
            <span>History</span>
          </button>
          <button
            className="topbar-button"
            onClick={() => void handleUndo()}
            disabled={!mapData}
            title="Undo last edit"
            aria-label="Undo"
          >
            <Undo2 size={15} />
            <span>Undo</span>
          </button>
          <button
            className="topbar-button"
            onClick={() => void handleRedo()}
            disabled={!mapData}
            title="Redo last edit"
            aria-label="Redo"
          >
            <Redo2 size={15} />
            <span>Redo</span>
          </button>
          <div className="topbar-think" ref={thinkMenuRef}>
            <button
              type="button"
              className="topbar-button"
              aria-haspopup="menu"
              aria-expanded={thinkMenuOpen}
              onClick={() => setThinkMenuOpen((open) => !open)}
              disabled={!mapData}
              title="Start a thinking move"
            >
              <Lightbulb size={15} />
              <span>Think</span>
            </button>
            {thinkMenuOpen && (
              <div role="menu" aria-label="Thinking moves" className="thinking-menu">
                {movesFor("map").map((move) => (
                  <button
                    key={move.id}
                    type="button"
                    role="menuitem"
                    className="button secondary small"
                    onClick={() => handleThinkingMove(move.id)}
                  >
                    {move.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            className="topbar-button"
            onClick={() => setHermesOpen(true)}
            title="Ask Hermes"
          >
            <Bot size={15} />
            <span>Hermes</span>
          </button>
          <button
            ref={presentationButtonRef}
            className="topbar-button presentation-toggle"
            onClick={openPresentation}
            title="Presentation mode"
            disabled={!mapData}
          >
            <MonitorPlay size={15} />
            <span>Presentation</span>
          </button>
          <ThemeToggle theme={theme} onToggleTheme={onToggleTheme} />
        </div>
      </header>

      <div className="canvas-stage">
        {loadError && !mapData ? (
          <div className="canvas-message">
            <div className="canvas-message-card">
              <h2>Could not open this map</h2>
              <p>{loadError}</p>
              <div className="canvas-message-actions">
                <button className="button secondary" onClick={refresh}>
                  <RefreshCw size={15} /> Try again
                </button>
                <button className="button primary" onClick={() => void guardExit()}>
                  Back to maps
                </button>
              </div>
            </div>
          </div>
        ) : loading && !mapData ? (
          <div className="canvas-message">
            <LoaderCircle size={22} className="spin" />
            <p>Opening map…</p>
          </div>
        ) : mapData ? (
          <>
            {outlineOpen ? (
              <MapOutline
                map={mapData}
                selectedId={selectedId}
                onSelect={selectNode}
                collapsedIds={collapsedIds}
                onToggleCollapse={toggleCollapse}
                presentation={presentation}
              />
            ) : (
              <GraphCanvas
                key={mapId}
                nodes={mapData.nodes}
                selectedId={selectedId}
                graveyard={graveyard}
                onSelect={selectNode}
                onError={(message) => showToast(message, "error")}
                linkSourceId={linkSourceId}
                onLinkTarget={handleLinkTarget}
                onCancelLink={() => setLinkSourceId(null)}
                panelInset={panelInset}
                collapsedIds={collapsedIds}
                onToggleCollapse={toggleCollapse}
                selectedIds={selectedIds}
                onToggleSelect={toggleSelect}
                presentation={presentation}
              />
            )}
            {mapData.nodes.length === 0 && (
              <div className="empty-map">
                <div className="empty-map-card">
                  <h2>Start this map</h2>
                  <p>Add the first idea to start shaping this seed.</p>
                  {!emptyFormOpen ? (
                    <div className="empty-map-actions">
                      <button
                        type="button"
                        className="button primary"
                        onClick={() => setEmptyFormOpen(true)}
                      >
                        <Plus size={16} /> Add first idea
                      </button>
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => setHermesOpen(true)}
                      >
                        <Bot size={16} /> Ask Hermes
                      </button>
                    </div>
                  ) : (
                    <form className="subform empty-map-form" onSubmit={handleCreateFirstIdea}>
                      <label className="meta-field">
                        <span className="meta-label">Title</span>
                        <input
                          value={emptyTitle}
                          onChange={(event) => setEmptyTitle(event.target.value)}
                          placeholder="Name the idea"
                          maxLength={200}
                          disabled={creatingFirst}
                          autoFocus
                        />
                      </label>
                      <label className="meta-field">
                        <span className="meta-label">Note (optional)</span>
                        <textarea
                          value={emptyNote}
                          onChange={(event) => setEmptyNote(event.target.value)}
                          rows={3}
                          placeholder="What is it?"
                          disabled={creatingFirst}
                        />
                      </label>
                      <div className="subform-actions">
                        <button
                          type="button"
                          className="button secondary small"
                          onClick={() => setEmptyFormOpen(false)}
                          disabled={creatingFirst}
                        >
                          Cancel
                        </button>
                        <button type="submit" className="button primary small" disabled={creatingFirst}>
                          Create first idea
                        </button>
                      </div>
                    </form>
                  )}
                  {mapData.seed && (
                    <blockquote className="seed-quote">{mapData.seed}</blockquote>
                  )}
                </div>
              </div>
            )}
            {mapData.nodes.length > 0 && mapData.nodes.every((node) => node.status === "rejected") && !graveyard && (
              <div className="canvas-hint">
                Everything here is in the graveyard. Toggle Graveyard to see rejected nodes.
              </div>
            )}
            {linkSourceId && (
              <div className="link-mode-bar" role="status">
                <span>Choose a node to link to</span>
                <button
                  type="button"
                  className="button secondary small"
                  onClick={() => setLinkSourceId(null)}
                >
                  Cancel
                </button>
              </div>
            )}
            {pendingLink && (
              <div className="link-mode-bar link-relation-bar" role="group" aria-label="Link relation">
                <span>Link as</span>
                {LINK_RELS.map((rel) => (
                  <button
                    key={rel}
                    type="button"
                    className="button secondary small"
                    onClick={() => void handleCreateLink(rel)}
                  >
                    {LINK_REL_LABELS[rel]}
                  </button>
                ))}
                <button
                  type="button"
                  className="button secondary small"
                  onClick={() => setPendingLink(null)}
                >
                  Cancel
                </button>
              </div>
            )}
            {selectedIds.size > 1 && !presentation && (
              <div className="bulk-bar" role="toolbar" aria-label="Bulk actions">
                <span className="bulk-count">{selectedIds.size} selected</span>
                <button
                  type="button"
                  className="button secondary small"
                  onClick={() => void handleBulkStatus("active")}
                  disabled={bulkBusy}
                >
                  Set active
                </button>
                <button
                  type="button"
                  className="button secondary small"
                  onClick={() => void handleBulkStatus("parked")}
                  disabled={bulkBusy}
                >
                  Set parked
                </button>
                <button
                  type="button"
                  className="button secondary small"
                  onClick={() => void handleBulkStatus("committed")}
                  disabled={bulkBusy}
                >
                  Commit
                </button>
                <button
                  type="button"
                  className="button danger small"
                  onClick={() => setConfirmBulkDelete(true)}
                  disabled={bulkBusy}
                >
                  Delete
                </button>
                <button
                  type="button"
                  className="button secondary small"
                  onClick={clearSelection}
                  disabled={bulkBusy}
                >
                  Clear selection
                </button>
              </div>
            )}
            {selectedId && (
              <SidePanel
                key={selectedId}
                map={mapData}
                nodeId={selectedId}
                node={nodeDetail}
                onClose={() => selectNode(null)}
                onSelectNode={selectNode}
                onEditNote={(nodeId) => setEditingNodeId(nodeId)}
                onStartLink={(nodeId) => {
                  setPendingLink(null);
                  setLinkSourceId(nodeId);
                }}
                onChanged={refresh}
                onError={(message) => showToast(message, "error")}
                onThinkingMove={handleThinkingMove}
                onOpenRelated={handleOpenRelated}
                presentation={presentation}
              />
            )}
            {editingNodeId && nodeDetail?.id === editingNodeId && (
              <NoteEditorPage
                node={nodeDetail}
                onClose={() => {
                  setEditingNodeId(null);
                  refresh();
                }}
                onChanged={refresh}
                onError={(message) => showToast(message, "error")}
                registerFlush={registerEditorFlush}
                presentation={presentation}
              />
            )}
            <HermesDock
              mapId={mapId}
              open={hermesOpen}
              onOpenChange={setHermesOpen}
              promptRequest={promptRequest}
            />
            {presentation && (
              <div className="presentation-overlay" role="region" aria-label="Presentation mode">
                <div className="presentation-content">
                  <div className="presentation-header">
                    <h1 className="presentation-title">{presentationTitle}</h1>
                    <button
                      ref={exitPresentationRef}
                      type="button"
                      className="button secondary"
                      onClick={() => setPresentation(false)}
                    >
                      Exit presentation
                    </button>
                  </div>
                  <div className="presentation-body">
                    <MarkdownView source={presentationDetail?.body ?? ""} />
                  </div>
                </div>
              </div>
            )}
          </>
        ) : null}
      </div>

      {mapData && (
        <MapHealthDialog
          mapId={mapId}
          open={healthOpen}
          onOpenChange={setHealthOpen}
          onSelectNode={selectNode}
        />
      )}

      {mapData && (
        <DecisionsDialog
          mapId={mapId}
          open={decisionsOpen}
          onOpenChange={setDecisionsOpen}
          onSelectNode={selectNode}
        />
      )}

      {mapData && (
        <SynthesisDialog
          map={mapData}
          open={synthesizeOpen}
          onOpenChange={setSynthesizeOpen}
          onChanged={refresh}
          onError={(message) => showToast(message, "error")}
        />
      )}

      {mapData && (
        <HistoryDialog
          mapId={mapId}
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          onRestored={refresh}
          onError={(message) => showToast(message, "error")}
        />
      )}

      {packageResult && (
        <PackageDialog
          path={packageResult.path}
          text={packageResult.text}
          onClose={() => setPackageResult(null)}
        />
      )}

      {confirmBulkDelete && (
        <ConfirmDialog
          title="Delete selected nodes"
          message={`Delete ${selectedIds.size} selected ${selectedIds.size === 1 ? "node" : "nodes"}? The center root and nodes with children will be skipped.`}
          confirmLabel="Delete"
          danger
          onConfirm={() => void handleBulkDelete()}
          onCancel={() => setConfirmBulkDelete(false)}
        />
      )}

      {toast && (
        <div className={`toast toast-${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}>
          <span>{toast.message}</span>
          <button className="icon-button small" onClick={() => setToast(null)} aria-label="Dismiss message">
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
