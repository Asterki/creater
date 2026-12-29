import type { NodeSummary, Point } from "../types";
import { NODE_COLLISION_RADIUS, ROOT_NODE_COLLISION_RADIUS } from "./canvasPhysics";

const START_ANGLE = -Math.PI / 2;
const BASE_RADIUS = ROOT_NODE_COLLISION_RADIUS + NODE_COLLISION_RADIUS + 24;
const RING_SPACING = 190;

/**
 * Deterministic radial tree layout around the center idea node.
 * Leaves share the full circle; every subtree gets an angular wedge
 * proportional to its number of leaves. Ring radii expand if a level is crowded.
 */
export function computeRadialLayout(nodes: NodeSummary[]): Record<string, Point> {
  if (nodes.length === 0) return {};
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const children = new Map<string, NodeSummary[]>();
  for (const node of nodes) {
    if (node.parent && byId.has(node.parent)) {
      const list = children.get(node.parent) ?? [];
      list.push(node);
      children.set(node.parent, list);
    }
  }
  for (const list of children.values()) {
    list.sort((a, b) => a.id.localeCompare(b.id));
  }

  const roots = nodes
    .filter((node) => node.parent === null || !byId.has(node.parent))
    .sort((a, b) => {
      if (a.type === "idea" && b.type !== "idea") return -1;
      if (b.type === "idea" && a.type !== "idea") return 1;
      return a.id.localeCompare(b.id);
    });
  const root = roots[0];
  if (!root) return {};

  const angles = new Map<string, number>();
  const depths = new Map<string, number>();

  const leafCount = (id: string): number => {
    const kids = children.get(id) ?? [];
    if (kids.length === 0) return 1;
    return kids.reduce((sum, kid) => sum + leafCount(kid.id), 0);
  };

  const place = (node: NodeSummary, start: number, span: number, depth: number) => {
    angles.set(node.id, start + span / 2);
    depths.set(node.id, depth);
    const kids = children.get(node.id) ?? [];
    const leafTotal = kids.reduce((sum, kid) => sum + leafCount(kid.id), 0);
    let cursor = start;
    for (const kid of kids) {
      const kidSpan = (span * leafCount(kid.id)) / leafTotal;
      place(kid, cursor, kidSpan, depth + 1);
      cursor += kidSpan;
    }
  };

  place(root, START_ANGLE, Math.PI * 2, 0);

  // Orphan nodes (should not occur in valid maps) ring the root at depth 1.
  let orphanIndex = 0;
  for (const node of nodes) {
    if (depths.has(node.id)) continue;
    angles.set(node.id, START_ANGLE + (Math.PI * 2 * orphanIndex) / Math.max(1, nodes.length));
    depths.set(node.id, 1);
    orphanIndex += 1;
  }

  const countByDepth = new Map<number, number>();
  for (const depth of depths.values()) {
    countByDepth.set(depth, (countByDepth.get(depth) ?? 0) + 1);
  }
  const maxDepth = Math.max(...depths.values(), 0);
  const radii: number[] = [0];
  for (let depth = 1; depth <= maxDepth; depth += 1) {
    const count = countByDepth.get(depth) ?? 0;
    const circumferenceNeed = (count * 210) / (Math.PI * 2);
    radii.push(
      Math.max(
        radii[depth - 1] + RING_SPACING,
        BASE_RADIUS + (depth - 1) * RING_SPACING,
        circumferenceNeed,
      ),
    );
  }

  const positions: Record<string, Point> = {};
  for (const node of nodes) {
    const depth = depths.get(node.id) ?? 0;
    if (node.id === root.id) {
      positions[node.id] = { x: 0, y: 0 };
      continue;
    }
    const angle = angles.get(node.id) ?? START_ANGLE;
    const radius = radii[depth] ?? depth * BASE_RADIUS;
    positions[node.id] = {
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
    };
  }
  return positions;
}
