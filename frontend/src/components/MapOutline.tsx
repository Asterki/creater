import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { MapRecord, NodeSummary } from "../types";
import { NodeTypeIcon } from "./NodeTypeIcon";

interface MapOutlineProps {
  map: MapRecord;
  selectedId: string | null;
  onSelect: (nodeId: string) => void;
  collapsedIds: Set<string>;
  onToggleCollapse: (nodeId: string) => void;
  presentation?: boolean;
}

export function hiddenDescendantIds(
  nodes: NodeSummary[],
  collapsedIds: Set<string>,
): Set<string> {
  const hidden = new Set<string>();
  if (collapsedIds.size === 0) return hidden;
  const children = new Map<string, string[]>();
  for (const node of nodes) {
    if (!node.parent || node.parent === node.id) continue;
    const list = children.get(node.parent);
    if (list) list.push(node.id);
    else children.set(node.parent, [node.id]);
  }
  for (const collapsedId of collapsedIds) {
    const stack = [...(children.get(collapsedId) ?? [])];
    while (stack.length > 0) {
      const id = stack.pop() as string;
      if (hidden.has(id)) continue;
      hidden.add(id);
      for (const kid of children.get(id) ?? []) stack.push(kid);
    }
  }
  return hidden;
}

function sortNodes(a: NodeSummary, b: NodeSummary): number {
  if (a.type === "idea" && b.type !== "idea") return -1;
  if (b.type === "idea" && a.type !== "idea") return 1;
  const titleCompare = a.title.localeCompare(b.title);
  return titleCompare !== 0 ? titleCompare : a.id.localeCompare(b.id);
}

export function MapOutline({
  map,
  selectedId,
  onSelect,
  collapsedIds,
  onToggleCollapse,
  presentation = false,
}: MapOutlineProps) {
  const navRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const element = navRef.current;
    if (!element) return;
    if (presentation) element.setAttribute("inert", "");
    else element.removeAttribute("inert");
  }, [presentation]);

  const nodes = map.nodes;
  const hidden = useMemo(() => hiddenDescendantIds(nodes, collapsedIds), [nodes, collapsedIds]);
  const tree = useMemo(() => {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const children = new Map<string, NodeSummary[]>();
    for (const node of nodes) {
      if (!node.parent || node.parent === node.id || !byId.has(node.parent)) continue;
      const list = children.get(node.parent);
      if (list) list.push(node);
      else children.set(node.parent, [node]);
    }
    for (const list of children.values()) list.sort(sortNodes);

    const roots = nodes
      .filter((node) => !node.parent || node.parent === node.id || !byId.has(node.parent))
      .sort(sortNodes);
    const reachable = new Set<string>();
    const mark = (node: NodeSummary) => {
      if (reachable.has(node.id)) return;
      reachable.add(node.id);
      for (const kid of children.get(node.id) ?? []) mark(kid);
    };
    for (const root of roots) mark(root);
    for (const node of [...nodes].sort(sortNodes)) {
      if (!reachable.has(node.id)) {
        roots.push(node);
        mark(node);
      }
    }
    return { children, roots };
  }, [nodes]);

  const renderRows = (
    node: NodeSummary,
    depth: number,
    seen: Set<string>,
  ): ReactNode[] => {
    if (seen.has(node.id) || hidden.has(node.id)) return [];
    seen.add(node.id);
    const kids = tree.children.get(node.id) ?? [];
    const collapsed = collapsedIds.has(node.id);
    const selected = node.id === selectedId;
    const row = (
      <li
        key={node.id}
        className={`outline-row${selected ? " is-selected" : ""}`}
        data-depth={depth}
        style={{ paddingLeft: `${depth * 18 + 8}px` }}
        onClick={() => onSelect(node.id)}
      >
        <button
          type="button"
          className="outline-select"
          aria-current={selected ? "true" : undefined}
        >
          <span className="outline-type-icon">
            <NodeTypeIcon type={node.type} />
          </span>
          <span className="outline-title">{node.title}</span>
          {kids.length > 0 && (
            <span className="outline-child-count" title={`${kids.length} children`}>
              {kids.length}
            </span>
          )}
        </button>
        {kids.length > 0 && (
          <button
            type="button"
            className="outline-collapse"
            aria-label={collapsed ? "Expand branch" : "Collapse branch"}
            aria-expanded={!collapsed}
            onClick={(event) => {
              event.stopPropagation();
              onToggleCollapse(node.id);
            }}
          >
            {collapsed ? (
              <ChevronRight size={14} aria-hidden="true" />
            ) : (
              <ChevronDown size={14} aria-hidden="true" />
            )}
          </button>
        )}
      </li>
    );
    if (collapsed) return [row];
    const childRows = kids.flatMap((kid) => renderRows(kid, depth + 1, seen));
    return [row, ...childRows];
  };

  const seen = new Set<string>();
  const rows = tree.roots.flatMap((root) => renderRows(root, 0, seen));

  return (
    <nav
      ref={navRef}
      className={`map-outline${presentation ? " is-presentation-hidden" : ""}`}
      aria-label="Map outline"
      aria-hidden={presentation || undefined}
    >
      <ul className="outline-list">{rows}</ul>
    </nav>
  );
}
