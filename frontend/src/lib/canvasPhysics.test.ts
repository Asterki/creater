import { describe, expect, it } from "vitest";
import { NODE_GAP, NODE_WIDTH, resolveOverlaps } from "./canvasPhysics";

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
