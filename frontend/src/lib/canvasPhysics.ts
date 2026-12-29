import {
  forceCollide,
  forceLink,
  forceSimulation,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import type { Point } from "../types";

export const NODE_WIDTH = 220;
export const NODE_HEIGHT = 112;
export const NODE_GAP = 16;
export const NODE_COLLISION_RADIUS = NODE_WIDTH / 2 + NODE_GAP / 2;

export interface PhysicsNode extends SimulationNodeDatum {
  id: string;
  x: number;
  y: number;
}

export interface PhysicsLink extends SimulationLinkDatum<PhysicsNode> {
  source: string | PhysicsNode;
  target: string | PhysicsNode;
}

export interface PhysicsGraph {
  nodes: PhysicsNode[];
  links: PhysicsLink[];
}

export type GraphSimulation = Simulation<PhysicsNode, PhysicsLink>;

interface GraphNode {
  id: string;
  parent: string | null;
}

export function buildPhysicsGraph(
  nodes: GraphNode[],
  positions: Record<string, Point>,
): PhysicsGraph {
  const physicsNodes: PhysicsNode[] = nodes.map((node) => ({
    id: node.id,
    x: positions[node.id]?.x ?? 0,
    y: positions[node.id]?.y ?? 0,
  }));
  const nodeIds = new Set(nodes.map((node) => node.id));
  const links: PhysicsLink[] = nodes
    .filter(
      (node) =>
        node.parent !== null &&
        nodeIds.has(node.parent) &&
        positions[node.id] &&
        positions[node.parent],
    )
    .map((node) => ({ source: node.parent as string, target: node.id }));
  return { nodes: physicsNodes, links };
}

export function createGraphSimulation(graph: PhysicsGraph): GraphSimulation {
  return forceSimulation<PhysicsNode>(graph.nodes)
    .force(
      "collide",
      forceCollide<PhysicsNode>(NODE_COLLISION_RADIUS).strength(0.9).iterations(2),
    )
    .force(
      "link",
      forceLink<PhysicsNode, PhysicsLink>(graph.links)
        .id((node) => node.id)
        .distance(260)
        .strength(0.05),
    )
    .velocityDecay(0.35)
    .alphaDecay(0.08);
}

/**
 * Synchronous collision settle for Tidy/fallback layouts. Uses d3-force's
 * collision solver so the same physics rules apply to drag and tidy.
 */
export function resolveOverlaps(
  positions: Record<string, Point>,
  fixedId: string | null,
  iterations = 8,
): Record<string, Point> {
  const ids = Object.keys(positions).sort();
  if (ids.length < 2) return { ...positions };
  const nodes: PhysicsNode[] = ids.map((id) => ({
    id,
    x: positions[id].x,
    y: positions[id].y,
    vx: 0,
    vy: 0,
    fx: id === fixedId ? positions[id].x : null,
    fy: id === fixedId ? positions[id].y : null,
  }));
  const simulation = forceSimulation<PhysicsNode>(nodes)
    .force(
      "collide",
      forceCollide<PhysicsNode>(NODE_COLLISION_RADIUS).strength(1).iterations(iterations),
    )
    .stop();
  simulation.tick(iterations);
  simulation.stop();
  const result: Record<string, Point> = {};
  for (const node of nodes) {
    result[node.id] = { x: node.x, y: node.y };
  }
  return result;
}
