import { describe, expect, it } from "vitest";
import {
  IDLE_WIGGLE,
  NODE_COLLISION_RADIUS,
  NODE_GAP,
  NODE_WIDTH,
  ROOT_NODE_COLLISION_RADIUS,
  buildPhysicsGraph,
  createGraphSimulation,
  createIdleSimulation,
  resolveOverlaps,
} from "./canvasPhysics";

describe("resolveOverlaps", () => {
  it("keeps the dragged node fixed and pushes an overlapping neighbour aside", () => {
    const result = resolveOverlaps(
      { a: { x: 0, y: 0 }, b: { x: 50, y: 0 } },
      "a",
    );
    expect(result.a).toEqual({ x: 0, y: 0 });
    expect(result.b.x).toBeGreaterThanOrEqual(NODE_WIDTH + NODE_GAP);
  });

  it("separates nodes with identical centers deterministically", () => {
    const result = resolveOverlaps(
      { a: { x: 10, y: 10 }, b: { x: 10, y: 10 } },
      null,
    );
    expect(result.a).not.toEqual(result.b);
    expect(Math.abs(result.a.x - result.b.x)).toBeGreaterThanOrEqual(NODE_WIDTH + NODE_GAP);
  });

  it("is a no-op for empty and single-node layouts", () => {
    expect(resolveOverlaps({}, null)).toEqual({});
    expect(resolveOverlaps({ a: { x: 4, y: 5 } }, "a")).toEqual({ a: { x: 4, y: 5 } });
  });

  it("always returns finite numbers", () => {
    const result = resolveOverlaps(
      { a: { x: 0, y: 0 }, b: { x: 0, y: 0 }, c: { x: 5, y: 2 } },
      "b",
    );
    for (const point of Object.values(result)) {
      expect(Number.isFinite(point.x)).toBe(true);
      expect(Number.isFinite(point.y)).toBe(true);
    }
  });
});


describe("createGraphSimulation", () => {
  it("only links nodes whose parent exists in the graphed node set", () => {
    const graph = buildPhysicsGraph(
      [
        { id: "a", parent: "missing" },
        { id: "b", parent: "a" },
      ],
      {
        a: { x: 0, y: 0 },
        b: { x: 100, y: 0 },
        missing: { x: 50, y: 50 },
      },
    );
    expect(graph.links).toEqual([{ source: "a", target: "b" }]);
    const simulation = createGraphSimulation(graph);
    simulation.tick(5);
    simulation.stop();
    const nodes = simulation.nodes();
    expect(Number.isFinite(nodes[0].x)).toBe(true);
    expect(Number.isFinite(nodes[1].y)).toBe(true);
  });

  it("gives the main idea a larger collision footprint than other nodes", () => {
    const graph = buildPhysicsGraph(
      [
        { id: "root", parent: null, type: "idea" },
        { id: "child", parent: "root", type: "concept" },
      ],
      { root: { x: 0, y: 0 }, child: { x: 420, y: 0 } },
    );
    const root = graph.nodes.find((item) => item.id === "root")!;
    const child = graph.nodes.find((item) => item.id === "child")!;
    expect(root.radius).toBe(ROOT_NODE_COLLISION_RADIUS);
    expect(child.radius).toBe(NODE_COLLISION_RADIUS);
    expect(root.radius).toBeGreaterThan(child.radius);
  });
});

describe("createIdleSimulation", () => {
  it("gently wiggles nodes around their resting position without drifting", () => {
    let now = 0;
    const graph = buildPhysicsGraph(
      [{ id: "node", parent: null, type: "idea" }],
      { node: { x: 120, y: -40 } },
    );
    const simulation = createIdleSimulation(graph, () => now);
    simulation.stop();
    let peakX = 0;
    let peakY = 0;
    for (let index = 0; index < 600; index += 1) {
      now += 16;
      simulation.tick();
      const node = simulation.nodes()[0];
      peakX = Math.max(peakX, Math.abs(node.x - 120));
      peakY = Math.max(peakY, Math.abs(node.y + 40));
    }
    expect(peakX).toBeGreaterThan(1.5);
    expect(peakY).toBeGreaterThan(1.5);
    expect(peakX).toBeLessThanOrEqual(IDLE_WIGGLE + 0.5);
    expect(peakY).toBeLessThanOrEqual(IDLE_WIGGLE + 0.5);
  });
});

describe("resolveOverlaps with node radii", () => {
  it("keeps the larger main idea clear of other nodes", () => {
    const radii = {
      root: ROOT_NODE_COLLISION_RADIUS,
      child: NODE_COLLISION_RADIUS,
    };
    const result = resolveOverlaps(
      { root: { x: 0, y: 0 }, child: { x: 200, y: 0 } },
      "root",
      8,
      radii,
    );
    const distance = Math.abs(result.child.x - result.root.x);
    expect(result.root).toEqual({ x: 0, y: 0 });
    expect(distance).toBeGreaterThanOrEqual(
      ROOT_NODE_COLLISION_RADIUS + NODE_COLLISION_RADIUS - 1,
    );
  });
});
