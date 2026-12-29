import { describe, expect, it } from "vitest";
import {
  NODE_GAP,
  NODE_WIDTH,
  buildPhysicsGraph,
  createGraphSimulation,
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
});
