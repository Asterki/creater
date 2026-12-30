import {
  PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ChevronDown,
  ChevronRight,
  Flag,
  LayoutGrid,
  Minus,
  Plus,
  Scan,
  Star,
} from "lucide-react";
import { api, errorMessage } from "../api";
import {
  NODE_COLLISION_RADIUS,
  NODE_HEIGHT,
  NODE_WIDTH,
  ROOT_NODE_COLLISION_RADIUS,
  ROOT_NODE_HEIGHT,
  ROOT_NODE_WIDTH,
  buildPhysicsGraph,
  createGraphSimulation,
  createIdleSimulation,
  isMainIdea,
  resolveOverlaps,
  type GraphSimulation,
} from "../lib/canvasPhysics";
import { computeRadialLayout } from "../lib/layout";
import { ensureNodeVisible, visibleViewportRect } from "../lib/viewport";
import type { NodeIcon, NodeSummary, NodeType, Point } from "../types";
import { CanvasMinimap } from "./CanvasMinimap";
import { hiddenDescendantIds } from "./MapOutline";
import { NodeTypeIcon, StatusGlyph } from "./NodeTypeIcon";

const ICON_TO_TYPE: Record<
  Exclude<NodeIcon, "default" | "star" | "flag">,
  NodeType
> = {
  lightbulb: "idea",
  question: "question",
  decision: "decision",
  evidence: "evidence",
  branch: "branch",
};

function NodeCardIcon({ type, icon }: { type: NodeType; icon: NodeIcon }) {
  if (icon === "default") return <NodeTypeIcon type={type} />;
  if (icon === "star") return <Star size={15} strokeWidth={1.8} aria-hidden="true" />;
  if (icon === "flag") return <Flag size={15} strokeWidth={1.8} aria-hidden="true" />;
  return <NodeTypeIcon type={ICON_TO_TYPE[icon]} />;
}

interface GraphCanvasProps {
  nodes: NodeSummary[];
  selectedId: string | null;
  graveyard: boolean;
  onSelect: (nodeId: string | null) => void;
  onError: (message: string) => void;
  linkSourceId?: string | null;
  onLinkTarget?: (nodeId: string) => void;
  onCancelLink?: () => void;
  panelInset?: number;
  collapsedIds?: Set<string>;
  onToggleCollapse?: (nodeId: string) => void;
  selectedIds?: Set<string>;
  onToggleSelect?: (nodeId: string) => void;
  presentation?: boolean;
}

const EMPTY_COLLAPSED = new Set<string>();
const ARROW_DIRECTIONS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

interface Transform {
  x: number;
  y: number;
  k: number;
}

interface DragState {
  nodeId: string;
  pointerId: number;
  startX: number;
  startY: number;
  origin: Point;
  current: Point;
  basePositions: Record<string, Point>;
  moved: boolean;
  shiftKey: boolean;
}

interface PanState {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  moved: boolean;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2.5;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function arrowEndpoint(
  from: Point,
  to: Point,
  target: NodeSummary,
  size?: { width: number; height: number },
): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 0.5) return to;
  const ux = dx / length;
  const uy = dy / length;
  const width = size?.width ?? (isMainIdea(target) ? ROOT_NODE_WIDTH : NODE_WIDTH);
  const height = size?.height ?? (isMainIdea(target) ? ROOT_NODE_HEIGHT : NODE_HEIGHT);
  const halfW = width / 2 + 6;
  const halfH = height / 2 + 6;
  const tx = Math.abs(ux) > 1e-6 ? halfW / Math.abs(ux) : Number.POSITIVE_INFINITY;
  const ty = Math.abs(uy) > 1e-6 ? halfH / Math.abs(uy) : Number.POSITIVE_INFINITY;
  const distance = Math.min(Math.min(tx, ty), length);
  return { x: to.x - ux * distance, y: to.y - uy * distance };
}

function hashSign(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0;
  }
  return hash % 2 === 0 ? 1 : -1;
}

export function GraphCanvas({
  nodes,
  selectedId,
  graveyard,
  onSelect,
  onError,
  linkSourceId = null,
  onLinkTarget,
  onCancelLink,
  panelInset = 0,
  collapsedIds = EMPTY_COLLAPSED,
  onToggleCollapse,
  selectedIds,
  onToggleSelect,
  presentation = false,
}: GraphCanvasProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pending, setPending] = useState<Record<string, Point>>({});
  const [transform, setTransformState] = useState<Transform>({ x: 0, y: 0, k: 1 });
  const transformRef = useRef<Transform>({ x: 0, y: 0, k: 1 });
  const [idleOffsets, setIdleOffsets] = useState<Record<string, Point>>({});
  const [cardSizes, setCardSizes] = useState<Record<string, { width: number; height: number }>>(
    {},
  );
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});
  const cardSizesRef = useRef<Record<string, { width: number; height: number }>>({});
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<DragState | null>(null);
  const physicsRef = useRef<GraphSimulation | null>(null);
  const idleRef = useRef<GraphSimulation | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const settleBaseRef = useRef<Record<string, Point> | null>(null);
  const pendingRef = useRef<Record<string, Point>>({});
  pendingRef.current = pending;
  const panRef = useRef<PanState | null>(null);
  const [panning, setPanning] = useState(false);
  const [animating, setAnimating] = useState(false);
  const animateTimerRef = useRef<number | null>(null);

  const setTransform = useCallback((updater: Transform | ((prev: Transform) => Transform)) => {
    setTransformState((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      transformRef.current = next;
      return next;
    });
  }, []);

  const animateTo = useCallback(
    (next: Transform) => {
      setAnimating(true);
      setTransform(next);
      if (animateTimerRef.current !== null) window.clearTimeout(animateTimerRef.current);
      animateTimerRef.current = window.setTimeout(() => {
        setAnimating(false);
        animateTimerRef.current = null;
      }, 200);
    },
    [setTransform],
  );

  useEffect(() => {
    return () => {
      if (animateTimerRef.current !== null) window.clearTimeout(animateTimerRef.current);
    };
  }, []);

  useLayoutEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      const width = rect.width || element.clientWidth || window.innerWidth || 0;
      const height = rect.height || element.clientHeight || window.innerHeight || 0;
      setViewportSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };
    measure();
    window.addEventListener("resize", measure);
    if (typeof ResizeObserver === "undefined") {
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const panToPoint = useCallback(
    (point: Point) => {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
      const width = viewportSize.width || window.innerWidth || 0;
      const height = viewportSize.height || window.innerHeight || 0;
      const view = visibleViewportRect(width, height, panelInset);
      setTransform((prev) => ({
        ...prev,
        x: view.x + view.width / 2 - point.x * prev.k,
        y: view.y + view.height / 2 - point.y * prev.k,
      }));
    },
    [panelInset, setTransform, viewportSize.width, viewportSize.height],
  );

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    if (presentation) element.setAttribute("inert", "");
    else element.removeAttribute("inert");
  }, [presentation]);

  const stopIdle = useCallback(() => {
    const simulation = idleRef.current;
    if (!simulation) return;
    simulation.on("tick", null);
    simulation.stop();
    idleRef.current = null;
  }, []);

  const layout = useMemo(() => computeRadialLayout(nodes), [nodes]);

  useEffect(() => {
    setPending((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next: Record<string, Point> = { ...prev };
      for (const id of keys) {
        const node = nodes.find((item) => item.id === id);
        if (!node) {
          delete next[id];
          changed = true;
          continue;
        }
        if (
          node.pos &&
          Math.abs(node.pos[0] - next[id].x) < 0.5 &&
          Math.abs(node.pos[1] - next[id].y) < 0.5
        ) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [nodes]);

  const basePositions = useMemo(() => {
    const result: Record<string, Point> = {};
    for (const node of nodes) {
      if (pending[node.id]) result[node.id] = pending[node.id];
      else if (node.pos) result[node.id] = { x: node.pos[0], y: node.pos[1] };
      else if (layout[node.id]) result[node.id] = layout[node.id];
    }
    return result;
  }, [nodes, pending, layout]);

  const basePositionsRef = useRef(basePositions);
  basePositionsRef.current = basePositions;
  const selectedPoint = selectedId ? basePositions[selectedId] : undefined;

  const positions = useMemo(() => {
    const result: Record<string, Point> = {};
    for (const [id, base] of Object.entries(basePositions)) {
      const offset = idleOffsets[id];
      result[id] = offset ? { x: base.x + offset.x, y: base.y + offset.y } : base;
    }
    return result;
  }, [basePositions, idleOffsets]);

  const positionsRef = useRef(positions);
  positionsRef.current = positions;

  const hiddenIds = useMemo(
    () => hiddenDescendantIds(nodes, collapsedIds),
    [nodes, collapsedIds],
  );

  const parentIds = useMemo(() => {
    const ids = new Set<string>();
    const nodeIds = new Set(nodes.map((node) => node.id));
    for (const node of nodes) {
      if (!node.parent || node.parent === node.id) continue;
      if (!graveyard && node.status === "rejected") continue;
      if (!nodeIds.has(node.parent)) continue;
      ids.add(node.parent);
    }
    return ids;
  }, [nodes, graveyard]);

  const visibleNodes = useMemo(
    () =>
      nodes.filter(
        (node) =>
          (graveyard || node.status !== "rejected") && !hiddenIds.has(node.id),
      ),
    [nodes, graveyard, hiddenIds],
  );

  useEffect(() => {
    if (dragging || visibleNodes.length === 0) return;
    setIdleOffsets((prev) => (Object.keys(prev).length === 0 ? prev : {}));
    const simulation = createIdleSimulation(buildPhysicsGraph(visibleNodes, basePositions));
    idleRef.current = simulation;
    simulation.on("tick", () => {
      const next: Record<string, Point> = {};
      for (const node of simulation.nodes()) {
        next[node.id] = { x: node.x - node.homeX, y: node.y - node.homeY };
      }
      setIdleOffsets(next);
    });
    return () => {
      simulation.on("tick", null);
      simulation.stop();
      if (idleRef.current === simulation) idleRef.current = null;
    };
  }, [basePositions, dragging, visibleNodes]);

  const selectInDirection = (fromId: string | null, dirX: number, dirY: number) => {
    if (!fromId) return;
    const from = basePositionsRef.current[fromId];
    if (!from) return;
    let best: { id: string; score: number } | null = null;
    for (const node of visibleNodes) {
      if (node.id === fromId) continue;
      const to = basePositionsRef.current[node.id];
      if (!to) continue;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const forward = dx * dirX + dy * dirY;
      if (forward <= 0) continue;
      const perp = Math.abs(dx * dirY - dy * dirX);
      const score = Math.hypot(dx, dy) + perp;
      if (!best || score < best.score) best = { id: node.id, score };
    }
    if (best) onSelect(best.id);
  };

  const visibleById = useMemo(
    () => new Map(visibleNodes.map((node) => [node.id, node])),
    [visibleNodes],
  );

  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);

  const measureCards = useCallback(() => {
    const previous = cardSizesRef.current;
    const next: Record<string, { width: number; height: number }> = {};
    let changed = false;
    for (const node of visibleNodes) {
      const element = cardRefs.current[node.id];
      if (!element || element.offsetWidth <= 0 || element.offsetHeight <= 0) continue;
      const size = { width: element.offsetWidth, height: element.offsetHeight };
      next[node.id] = size;
      const old = previous[node.id];
      if (!old || old.width !== size.width || old.height !== size.height) changed = true;
    }
    if (Object.keys(previous).length !== Object.keys(next).length) changed = true;
    if (!changed) return;
    cardSizesRef.current = next;
    setCardSizes(next);
  }, [visibleNodes]);

  useLayoutEffect(() => {
    measureCards();
  }, [measureCards]);

  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measureCards());
    for (const node of visibleNodes) {
      const element = cardRefs.current[node.id];
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [measureCards, visibleNodes]);

  const parentEdges = useMemo(
    () =>
      visibleNodes
        .filter((node) => node.parent && visibleById.has(node.parent))
        .map((node) => ({ id: `p-${node.id}`, source: node.parent as string, target: node.id })),
    [visibleNodes, visibleById],
  );

  const crossEdges = useMemo(() => {
    const result: {
      id: string;
      source: string;
      target: string;
      rel: string;
      sign: number;
    }[] = [];
    for (const node of visibleNodes) {
      for (const edge of node.edges) {
        if (!visibleById.has(edge.to)) continue;
        const id = `x-${node.id}-${edge.to}-${edge.rel}`;
        result.push({
          id,
          source: node.id,
          target: edge.to,
          rel: edge.rel,
          sign: hashSign(id),
        });
      }
    }
    return result;
  }, [visibleNodes, visibleById]);

  const highlighted = useMemo(() => {
    if (!hoveredId) return null;
    const set = new Set<string>([hoveredId]);
    let cursor = nodeById.get(hoveredId);
    while (cursor?.parent) {
      set.add(cursor.parent);
      cursor = nodeById.get(cursor.parent);
    }
    for (const node of nodes) {
      if (node.parent === hoveredId) set.add(node.id);
      for (const edge of node.edges) {
        if (node.id === hoveredId) set.add(edge.to);
        if (edge.to === hoveredId) set.add(node.id);
      }
    }
    return set;
  }, [hoveredId, nodes, nodeById]);

  const isDimmed = (id: string) => highlighted !== null && !highlighted.has(id);

  const fitView = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    const view = visibleViewportRect(rect.width, rect.height, panelInset);
    const points = visibleNodes
      .map((node) => ({ node, point: basePositionsRef.current[node.id] }))
      .filter((entry): entry is { node: NodeSummary; point: Point } => Boolean(entry.point));
    if (points.length === 0) {
      setTransform({ x: view.x + view.width / 2, y: view.y + view.height / 2, k: 1 });
      return;
    }
    const minX =
      Math.min(
        ...points.map(({ node, point }) => point.x - (isMainIdea(node) ? ROOT_NODE_WIDTH : NODE_WIDTH) / 2),
      ) - 60;
    const maxX =
      Math.max(
        ...points.map(({ node, point }) => point.x + (isMainIdea(node) ? ROOT_NODE_WIDTH : NODE_WIDTH) / 2),
      ) + 60;
    const minY =
      Math.min(
        ...points.map(({ node, point }) => point.y - (isMainIdea(node) ? ROOT_NODE_HEIGHT : NODE_HEIGHT) / 2),
      ) - 50;
    const maxY =
      Math.max(
        ...points.map(({ node, point }) => point.y + (isMainIdea(node) ? ROOT_NODE_HEIGHT : NODE_HEIGHT) / 2),
      ) + 50;
    const width = Math.max(1, maxX - minX);
    const height = Math.max(1, maxY - minY);
    const k = clamp(Math.min((view.width - 64) / width, (view.height - 64) / height), 0.3, 1.15);
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    setTransform({
      x: view.x + view.width / 2 - centerX * k,
      y: view.y + view.height / 2 - centerY * k,
      k,
    });
  }, [visibleNodes, panelInset, setTransform]);

  const fitViewRef = useRef(fitView);
  fitViewRef.current = fitView;

  useEffect(() => {
    const frame = requestAnimationFrame(() => fitViewRef.current());
    return () => cancelAnimationFrame(frame);
    // Fit once when the canvas mounts for a map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !selectedId || panelInset <= 0 || !selectedPoint || dragRef.current || physicsRef.current) return;
    const selectedNode = visibleById.get(selectedId) ?? nodeById.get(selectedId);
    const root = selectedNode ? isMainIdea(selectedNode) : false;
    const rect = viewport.getBoundingClientRect();
    const view = visibleViewportRect(rect.width, rect.height, panelInset);
    const next = ensureNodeVisible(
      selectedPoint,
      transformRef.current,
      view,
      32,
      root ? ROOT_NODE_WIDTH : NODE_WIDTH,
      root ? ROOT_NODE_HEIGHT : NODE_HEIGHT,
    );
    if (next !== transformRef.current) animateTo(next);
  }, [selectedId, panelInset, selectedPoint?.x, selectedPoint?.y, animateTo, visibleById, nodeById]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const pointerX = event.clientX - rect.left;
      const pointerY = event.clientY - rect.top;
      const factor = Math.exp(-event.deltaY * 0.0014);
      setTransform((prev) => {
        const k = clamp(prev.k * factor, MIN_ZOOM, MAX_ZOOM);
        const ratio = k / prev.k;
        return {
          k,
          x: pointerX - (pointerX - prev.x) * ratio,
          y: pointerY - (pointerY - prev.y) * ratio,
        };
      });
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [setTransform]);

  const zoomBy = useCallback(
    (factor: number) => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const rect = viewport.getBoundingClientRect();
      const centerX = rect.width / 2;
      const centerY = rect.height / 2;
      setTransform((prev) => {
        const k = clamp(prev.k * factor, MIN_ZOOM, MAX_ZOOM);
        const ratio = k / prev.k;
        return {
          k,
          x: centerX - (centerX - prev.x) * ratio,
          y: centerY - (centerY - prev.y) * ratio,
        };
      });
    },
    [setTransform],
  );

  const stopPhysics = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (physicsRef.current) {
      physicsRef.current.stop();
      physicsRef.current = null;
    }
  }, []);

  const persistPending = useCallback(() => {
    const base = settleBaseRef.current;
    settleBaseRef.current = null;
    if (!base) return;
    const updates: { id: string; pos: [number, number] }[] = [];
    for (const [id, point] of Object.entries(pendingRef.current)) {
      const origin = base[id];
      if (!origin) continue;
      if (Math.abs(point.x - origin.x) > 0.5 || Math.abs(point.y - origin.y) > 0.5) {
        updates.push({
          id,
          pos: [Math.round(point.x * 10) / 10, Math.round(point.y * 10) / 10],
        });
      }
    }
    if (updates.length === 0) return;
    Promise.all(updates.map((entry) => api.patchNode(entry.id, { pos: entry.pos }))).catch((error) => {
      onError(`Could not save position: ${errorMessage(error)}`);
    });
  }, [onError]);

  useEffect(() => {
    return () => {
      stopIdle();
      stopPhysics();
    };
  }, [stopIdle, stopPhysics]);

  const handleViewportPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest(".node-card, .graph-controls, .canvas-minimap")) return;
    const current = transformRef.current;
    panRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: current.x,
      originY: current.y,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setAnimating(false);
    setPanning(true);
  };

  const handleViewportPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    const dx = event.clientX - pan.startX;
    const dy = event.clientY - pan.startY;
    if (!pan.moved && Math.hypot(dx, dy) > 4) pan.moved = true;
    if (pan.moved) {
      setTransform((prev) => ({ ...prev, x: pan.originX + dx, y: pan.originY + dy }));
    }
  };

  const handleViewportPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    panRef.current = null;
    setPanning(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!pan.moved) {
      if (linkSourceId && onCancelLink) onCancelLink();
      else onSelect(null);
    }
  };

  const handleNodePointerDown = (
    event: ReactPointerEvent<HTMLElement>,
    nodeId: string,
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const origin = positionsRef.current[nodeId];
    if (!origin) return;
    if (settleBaseRef.current) {
      stopPhysics();
      persistPending();
      setDragging(false);
    } else {
      stopPhysics();
    }
    dragRef.current = {
      nodeId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin,
      current: origin,
      basePositions: { ...basePositionsRef.current },
      moved: false,
      shiftKey: event.shiftKey,
    };
    setAnimating(false);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleNodePointerMove = (
    event: ReactPointerEvent<HTMLElement>,
    nodeId: string,
  ) => {
    const drag = dragRef.current;
    if (!drag || drag.nodeId !== nodeId || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const zoom = transformRef.current.k;
    const dx = (event.clientX - drag.startX) / zoom;
    const dy = (event.clientY - drag.startY) / zoom;
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4) {
      drag.moved = true;
    }
    if (drag.moved) {
      const point = { x: drag.origin.x + dx, y: drag.origin.y + dy };
      drag.current = point;
      if (!physicsRef.current) {
        stopIdle();
        setIdleOffsets({});
        setDragging(true);
        const graph = buildPhysicsGraph(visibleNodes, drag.basePositions);
        const simulation = createGraphSimulation(graph);
        settleBaseRef.current = drag.basePositions;
        simulation.on("tick", () => {
          const next: Record<string, Point> = { ...pendingRef.current };
          for (const node of simulation.nodes()) {
            next[node.id] = { x: node.x ?? 0, y: node.y ?? 0 };
          }
          pendingRef.current = next;
          setPending(next);
        });
        physicsRef.current = simulation;
        simulation.alpha(0.8).alphaTarget(0.2).restart();
      }
      const simulation = physicsRef.current;
      const simNode = simulation.nodes().find((node) => node.id === nodeId);
      if (simNode) {
        simNode.fx = point.x;
        simNode.fy = point.y;
        simNode.x = point.x;
        simNode.y = point.y;
      }
      simulation.alpha(Math.max(simulation.alpha(), 0.4));
      setPending((prev) => {
        const next = { ...prev, [nodeId]: point };
        pendingRef.current = next;
        return next;
      });
    }
  };

  const handleNodePointerUp = (
    event: ReactPointerEvent<HTMLElement>,
    nodeId: string,
  ) => {
    const drag = dragRef.current;
    if (!drag || drag.nodeId !== nodeId || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!drag.moved) {
      if (linkSourceId && onLinkTarget) {
        onLinkTarget(nodeId);
      } else if (drag.shiftKey && onToggleSelect) {
        onToggleSelect(nodeId);
      } else {
        onSelect(nodeId);
      }
      return;
    }
    const simulation = physicsRef.current;
    if (!simulation) return;
    simulation.alphaTarget(0);
    if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = window.setTimeout(() => {
      settleTimerRef.current = null;
      if (physicsRef.current) {
        physicsRef.current.on("tick", null);
        physicsRef.current.stop();
        physicsRef.current = null;
      }
      persistPending();
      setDragging(false);
    }, 220);
  };

  const tidyLayout = useCallback(() => {
    if (visibleNodes.length === 0) return;
    stopIdle();
    setIdleOffsets({});
    if (settleBaseRef.current) {
      stopPhysics();
      persistPending();
      setDragging(false);
    } else {
      stopPhysics();
    }
    const layout = computeRadialLayout(visibleNodes);
    const radii: Record<string, number> = {};
    for (const node of visibleNodes) {
      radii[node.id] = isMainIdea(node) ? ROOT_NODE_COLLISION_RADIUS : NODE_COLLISION_RADIUS;
    }
    const resolved = resolveOverlaps(layout, null, 8, radii);
    const updates = visibleNodes.map((node) => {
      const point = resolved[node.id] ?? layout[node.id] ?? { x: 0, y: 0 };
      return {
        id: node.id,
        point,
        pos: [Math.round(point.x * 10) / 10, Math.round(point.y * 10) / 10] as [number, number],
      };
    });
    setPending((prev) => {
      const next = { ...prev };
      for (const entry of updates) next[entry.id] = entry.point;
      return next;
    });
    Promise.all(updates.map((entry) => api.patchNode(entry.id, { pos: entry.pos })))
      .then(() => {
        window.setTimeout(() => fitView(), 0);
      })
      .catch((error) => onError(`Could not tidy layout: ${errorMessage(error)}`));
  }, [
    visibleNodes,
    setPending,
    fitView,
    onError,
    stopIdle,
    stopPhysics,
    persistPending,
  ]);

  return (
    <div
      ref={viewportRef}
      className={`graph-viewport${panning ? " is-panning" : ""}${presentation ? " is-presentation" : ""}`}
      tabIndex={presentation ? -1 : 0}
      aria-label="Graph canvas"
      aria-hidden={presentation || undefined}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        const direction = ARROW_DIRECTIONS[event.key];
        if (direction) {
          event.preventDefault();
          selectInDirection(selectedId, direction[0], direction[1]);
          return;
        }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          if (!selectedId) return;
          if (linkSourceId && onLinkTarget) {
            onLinkTarget(selectedId);
          } else if (event.key === " " && onToggleSelect) {
            onToggleSelect(selectedId);
          } else {
            onSelect(selectedId);
          }
        }
      }}
      onPointerDown={handleViewportPointerDown}
      onPointerMove={handleViewportPointerMove}
      onPointerUp={handleViewportPointerUp}
      onPointerCancel={handleViewportPointerUp}
    >
      <div
        className={`graph-world${animating ? " is-animating" : ""}`}
        style={{
          transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.k})`,
        }}
      >
        <svg className="graph-edges" aria-hidden="true">
          <defs>
            <marker
              id="cross-arrow"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 9 5 L 0 9 z" fill="var(--accent)" />
            </marker>
            <marker
              id="parent-arrow"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 9 5 L 0 9 z" fill="var(--on-surface-muted)" />
            </marker>
          </defs>

          {parentEdges.map((edge) => {
            const from = positions[edge.source];
            const to = positions[edge.target];
            if (!from || !to) return null;
            const targetNode = nodeById.get(edge.target);
            const end = targetNode
              ? arrowEndpoint(from, to, targetNode, cardSizes[edge.target])
              : to;
            const dim = isDimmed(edge.source) && isDimmed(edge.target);
            return (
              <line
                key={edge.id}
                x1={from.x}
                y1={from.y}
                x2={end.x}
                y2={end.y}
                markerEnd="url(#parent-arrow)"
                className={`edge-parent${dim ? " is-dimmed" : ""}`}
              />
            );
          })}

          {crossEdges.map((edge) => {
            const from = positions[edge.source];
            const to = positions[edge.target];
            if (!from || !to) return null;
            const dx = to.x - from.x;
            const dy = to.y - from.y;
            const length = Math.hypot(dx, dy) || 1;
            const bend = clamp(length * 0.14, 26, 72) * edge.sign;
            const nx = -dy / length;
            const ny = dx / length;
            const cx = (from.x + to.x) / 2 + nx * bend;
            const cy = (from.y + to.y) / 2 + ny * bend;
            const labelX = (from.x + 2 * cx + to.x) / 4;
            const labelY = (from.y + 2 * cy + to.y) / 4;
            const dim =
              (isDimmed(edge.source) || isDimmed(edge.target)) &&
              !(highlighted?.has(edge.source) && highlighted?.has(edge.target));
            const active = highlighted?.has(edge.source) && highlighted?.has(edge.target);
            const labelWidth = edge.rel.length * 6.2 + 12;
            return (
              <g key={edge.id} className={`edge-cross${dim ? " is-dimmed" : ""}${active ? " is-active" : ""}`}>
                <path
                  d={`M ${from.x} ${from.y} Q ${cx} ${cy} ${to.x} ${to.y}`}
                  markerEnd="url(#cross-arrow)"
                />
                <rect
                  x={labelX - labelWidth / 2}
                  y={labelY - 9}
                  width={labelWidth}
                  height={18}
                  rx={4}
                  className="edge-label-bg"
                />
                <text x={labelX} y={labelY + 3.5} textAnchor="middle" className="edge-label">
                  {edge.rel}
                </text>
              </g>
            );
          })}
        </svg>

        {visibleNodes.map((node) => {
          const point = positions[node.id];
          if (!point) return null;
          const isRejected = node.status === "rejected";
          const reason = node.rejected_reason || "No reason recorded";
          const isSelected = node.id === selectedId || Boolean(selectedIds?.has(node.id));
          return (
            <article
              key={node.id}
              ref={(element) => {
                cardRefs.current[node.id] = element;
              }}
              className={[
                "node-card",
                `type-${node.type}`,
                `status-${node.status}`,
                isMainIdea(node) ? "is-center" : "",
                linkSourceId === node.id ? "is-link-source" : "",
                linkSourceId && linkSourceId !== node.id ? "is-link-target" : "",
                node.draft ? "is-draft" : "",
                isSelected ? "is-selected" : "",
                isRejected ? "is-rejected" : "",
                isDimmed(node.id) ? "is-dimmed" : "",
                highlighted?.has(node.id) ? "is-highlighted" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              data-color={node.color}
              style={{ left: point.x, top: point.y }}
              tabIndex={presentation ? -1 : 0}
              aria-label={`${node.type}: ${node.title} (${node.status}${node.draft ? ", draft" : ""})`}
              aria-current={isSelected ? "true" : undefined}
              title={isRejected ? `Rejected: ${reason}` : node.title}
              onPointerDown={(event) => handleNodePointerDown(event, node.id)}
              onPointerMove={(event) => handleNodePointerMove(event, node.id)}
              onPointerUp={(event) => handleNodePointerUp(event, node.id)}
              onPointerCancel={(event) => handleNodePointerUp(event, node.id)}
              onPointerEnter={() => setHoveredId(node.id)}
              onPointerLeave={() => setHoveredId((current) => (current === node.id ? null : current))}
              onFocus={() => setHoveredId(node.id)}
              onBlur={() => setHoveredId((current) => (current === node.id ? null : current))}
              onKeyDown={(event) => {
                const direction = ARROW_DIRECTIONS[event.key];
                if (direction) {
                  event.preventDefault();
                  event.stopPropagation();
                  selectInDirection(selectedId ?? node.id, direction[0], direction[1]);
                  return;
                }
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  event.stopPropagation();
                  if (linkSourceId && onLinkTarget) {
                    onLinkTarget(node.id);
                  } else if (event.key === " " && onToggleSelect) {
                    onToggleSelect(node.id);
                  } else {
                    onSelect(node.id);
                  }
                }
              }}
            >
              <div className="node-card-top">
                <span className="node-type-icon" title={node.type}>
                  <NodeCardIcon type={node.type} icon={node.icon} />
                </span>
                <span className="node-badges">
                  <StatusGlyph status={node.status} />
                  {node.draft && <span className="draft-chip">draft</span>}
                </span>
              </div>
              {parentIds.has(node.id) && onToggleCollapse && (
                <button
                  type="button"
                  className="node-collapse-button"
                  aria-label={
                    collapsedIds.has(node.id) ? "Expand branch" : "Collapse branch"
                  }
                  aria-expanded={!collapsedIds.has(node.id)}
                  onPointerDown={(event) => event.stopPropagation()}
                  onPointerUp={(event) => event.stopPropagation()}
                  onKeyDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleCollapse(node.id);
                  }}
                >
                  {collapsedIds.has(node.id) ? (
                    <ChevronRight size={14} aria-hidden="true" />
                  ) : (
                    <ChevronDown size={14} aria-hidden="true" />
                  )}
                </button>
              )}
              <div className="node-title">{node.title}</div>
              {node.snippet && <div className="node-snippet">{node.snippet}</div>}
              {node.status !== "active" && (
                <div className="node-card-bottom">
                  <span className={`node-status status-badge-${node.status}`}>{node.status}</span>
                </div>
              )}
              {isRejected && (
                <div className="rejected-reason" role="tooltip">
                  <strong>Rejected</strong>
                  <span>{reason}</span>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {!presentation && visibleNodes.length >= 2 && (
        <CanvasMinimap
          nodes={visibleNodes}
          positions={positions}
          transform={transform}
          viewport={viewportSize}
          onPanTo={panToPoint}
        />
      )}

      <div
        className="graph-controls"
        onPointerDown={(event) => event.stopPropagation()}
        aria-label="Canvas controls"
      >
        <button
          className="graph-control-button"
          onClick={tidyLayout}
          aria-label="Tidy layout"
          title="Tidy layout"
          disabled={visibleNodes.length === 0}
        >
          <LayoutGrid size={16} />
        </button>
        <button className="graph-control-button" onClick={() => zoomBy(1.2)} aria-label="Zoom in" title="Zoom in">
          <Plus size={16} />
        </button>
        <button className="graph-control-button" onClick={() => zoomBy(1 / 1.2)} aria-label="Zoom out" title="Zoom out">
          <Minus size={16} />
        </button>
        <button className="graph-control-button" onClick={() => fitView()} aria-label="Fit to view" title="Fit to view">
          <Scan size={16} />
        </button>
      </div>
    </div>
  );
}
