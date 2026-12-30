import { describe, expect, it } from "vitest";
import { computeRadialLayout } from "./layout";
import { NODE_COLLISION_RADIUS, ROOT_NODE_COLLISION_RADIUS } from "./canvasPhysics";
import type { NodeSummary } from "../types";

function node(id: string, overrides: Partial<NodeSummary> = {}): NodeSummary {
  return {
    id,
    map: "map",
    type: "concept",
    status: "active",
    title: id,
    snippet: "",
    parent: null,
    edges: [],
    draft: false,
    pos: null,
    tags: [],
    color: "neutral",
    icon: "default",
    ...overrides,
  };
}

describe("computeRadialLayout", () => {
  it("returns an empty map for no nodes", () => {
    expect(computeRadialLayout([])).toEqual({});
  });

  it("places the root idea at the origin and children on a positive radius", () => {
    const layout = computeRadialLayout([
      node("n-root", { type: "idea", title: "Root" }),
      node("n-child", { parent: "n-root" }),
    ]);
    expect(layout["n-root"]).toEqual({ x: 0, y: 0 });
    const child = layout["n-child"];
    expect(Math.hypot(child.x, child.y)).toBeGreaterThan(0);
  });

  it("leaves enough room around the larger main idea", () => {
    const layout = computeRadialLayout([
      node("n-root", { type: "idea", title: "Root" }),
      node("n-child", { parent: "n-root" }),
    ]);
    const root = layout["n-root"];
    const child = layout["n-child"];
    expect(Math.hypot(child.x - root.x, child.y - root.y)).toBeGreaterThanOrEqual(
      ROOT_NODE_COLLISION_RADIUS + NODE_COLLISION_RADIUS,
    );
  });
});
