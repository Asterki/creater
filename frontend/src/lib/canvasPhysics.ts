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
export const ROOT_NODE_WIDTH = 320;
export const ROOT_NODE_HEIGHT = 160;
export const NODE_GAP = 16;
export const NODE_COLLISION_RADIUS = NODE_WIDTH / 2 + NODE_GAP / 2;
export const ROOT_NODE_COLLISION_RADIUS = ROOT_NODE_WIDTH / 2 + NODE_GAP / 2;
export const IDLE_WIGGLE = 3;

export interface PhysicsNode extends SimulationNodeDatum {
  id: string;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  radius: number;
  phase: number;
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
  type?: string;
}

export function isMainIdea(node: { parent: string | null; type?: string }): boolean {
  return node.parent === null && node.type === "idea";
}

function phaseFor(id: string): number {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 6283) / 1000;
}

export function buildPhysicsGraph(
  nodes: GraphNode[],
  positions: Record<string, Point>,
): PhysicsGraph {
  const physicsNodes: PhysicsNode[] = nodes.map((node) => {
    const position = positions[node.id] ?? { x: 0, y: 0 };
    return {
      id: node.id,
      x: position.x,
      y: position.y,
      homeX: position.x,
      homeY: position.y,
      radius: isMainIdea(node) ? ROOT_NODE_COLLISION_RADIUS : NODE_COLLISION_RADIUS,
      phase: phaseFor(node.id),
    };
  });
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
      forceCollide<PhysicsNode>((node) => node.radius).strength(0.9).iterations(2),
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

function createWiggleForce(amplitude: number, now: () => number) {
  let nodes: PhysicsNode[] = [];
  const force = (alpha: number) => {
    const seconds = now() / 1000;
    for (const node of nodes) {
      if (node.fx != null || node.fy != null) continue;
      const targetX = node.homeX + Math.sin(seconds * 0.9 + node.phase) * amplitude;
      const targetY = node.homeY + Math.cos(seconds * 0.7 + node.phase * 1.7) * amplitude;
      node.vx = (node.vx ?? 0) + (targetX - node.x) * 0.12 * alpha;
      node.vy = (node.vy ?? 0) + (targetY - node.y) * 0.12 * alpha;
    }
  };
  force.initialize = (list: PhysicsNode[]) => {
    nodes = list;
  };
  return force;
}

export function createIdleSimulation(
  graph: PhysicsGraph,
  now: () => number = () => performance.now(),
): GraphSimulation {
  return forceSimulation<PhysicsNode>(graph.nodes)
    .force(
      "collide",
      forceCollide<PhysicsNode>((node) => node.radius).strength(0.6).iterations(1),
    )
    .force("wiggle", createWiggleForce(IDLE_WIGGLE, now))
    .velocityDecay(0.45)
    .alphaDecay(0)
    .alpha(0.5);
}

/**
 * Synchronous collision settle for Tidy/fallback layouts. Uses d3-force's
 * collision solver so the same physics rules apply to drag and tidy.
 */
export function resolveOverlaps(
  positions: Record<string, Point>,
  fixedId: string | null,
  iterations = 8,
  radii: Record<string, number> = {},
): Record<string, Point> {
  const ids = Object.keys(positions).sort();
  if (ids.length < 2) return { ...positions };
  const nodes: PhysicsNode[] = ids.map((id) => ({
    id,
    x: positions[id].x,
    y: positions[id].y,
    homeX: positions[id].x,
    homeY: positions[id].y,
    radius: radii[id] ?? NODE_COLLISION_RADIUS,
    phase: 0,
    vx: 0,
    vy: 0,
    fx: id === fixedId ? positions[id].x : null,
    fy: id === fixedId ? positions[id].y : null,
  }));
  const simulation = forceSimulation<PhysicsNode>(nodes)
    .force(
      "collide",
      forceCollide<PhysicsNode>((node) => node.radius).strength(1).iterations(iterations),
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
