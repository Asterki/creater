import { describe, expect, it } from "vitest";
import { ensureNodeVisible, visibleViewportRect } from "./viewport";

describe("visibleViewportRect", () => {
  it("subtracts the desktop side panel width", () => {
    expect(visibleViewportRect(1200, 800, 420)).toEqual({
      x: 0,
      y: 0,
      width: 780,
      height: 800,
    });
  });

  it("returns the full width when the panel is closed or on mobile", () => {
    expect(visibleViewportRect(1200, 800, 0)).toEqual({
      x: 0,
      y: 0,
      width: 1200,
      height: 800,
    });
  });
});

describe("ensureNodeVisible", () => {
  const rect = visibleViewportRect(1200, 800, 420);
  const transform = { x: 0, y: 0, k: 1 };

  it("pans a node hidden behind the panel into the visible rect", () => {
    const result = ensureNodeVisible({ x: 1100, y: 300 }, transform, rect);
    const screenX = 1100 * result.k + result.x;
    expect(screenX).toBeLessThanOrEqual(rect.x + rect.width - 32);
    expect(screenX).toBeGreaterThanOrEqual(rect.x + 32);
    expect(result.k).toBe(1);
    expect(result.y).toBe(0);
  });

  it("leaves an already-visible node unchanged", () => {
    const point = { x: 300, y: 300 };
    expect(ensureNodeVisible(point, transform, rect)).toEqual(transform);
  });
});
