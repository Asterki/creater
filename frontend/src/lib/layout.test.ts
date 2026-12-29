import { describe, expect, it } from "vitest";
import { computeRadialLayout } from "./layout";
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
});
