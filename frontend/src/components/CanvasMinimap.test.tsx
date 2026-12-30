import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { NodeSummary } from "../types";
import { CanvasMinimap } from "./CanvasMinimap";

function node(id: string, parent: string | null = null): NodeSummary {
  return {
    id,
    map: "map",
    type: parent ? "concept" : "idea",
    status: "active",
    title: id,
    snippet: "",
    parent,
    edges: [],
    draft: false,
    pos: [0, 0],
    tags: [],
    color: "neutral",
    icon: "default",
  };
}

const nodes = [node("root"), node("child", "root")];
const positions = { root: { x: 0, y: 0 }, child: { x: 240, y: 80 } };
const transform = { x: 0, y: 0, k: 1 };
const viewport = { width: 1000, height: 700 };

describe("CanvasMinimap", () => {
  it("renders nothing when there are no nodes", () => {
    const { container } = render(
      <CanvasMinimap
        nodes={[]}
        positions={{}}
        transform={transform}
        viewport={viewport}
        onPanTo={vi.fn()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renders a labeled minimap with a viewport indicator", () => {
    const { container } = render(
      <CanvasMinimap
        nodes={nodes}
        positions={positions}
        transform={transform}
        viewport={viewport}
        onPanTo={vi.fn()}
      />,
    );
    expect(screen.getByRole("img", { name: "Map minimap" })).toBeInTheDocument();
    expect(container.querySelector(".minimap-viewport")).toBeInTheDocument();
    expect(container.querySelectorAll(".minimap-node")).toHaveLength(2);
  });

  it("calls onPanTo with finite world points on pointer down and drag", () => {
    const onPanTo = vi.fn();
    render(
      <CanvasMinimap
        nodes={nodes}
        positions={positions}
        transform={transform}
        viewport={viewport}
        onPanTo={onPanTo}
      />,
    );
    const minimap = screen.getByRole("img", { name: "Map minimap" });
    vi.spyOn(minimap, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 180,
      bottom: 120,
      width: 180,
      height: 120,
      toJSON: () => ({}),
    } as DOMRect);

    fireEvent.pointerDown(minimap, { button: 0, pointerId: 1, clientX: 90, clientY: 60 });
    expect(onPanTo).toHaveBeenCalled();
    const first = onPanTo.mock.calls[0][0] as { x: number; y: number };
    expect(Number.isFinite(first.x)).toBe(true);
    expect(Number.isFinite(first.y)).toBe(true);

    fireEvent.pointerMove(minimap, { pointerId: 1, clientX: 120, clientY: 70 });
    expect(onPanTo.mock.calls.length).toBeGreaterThan(1);
    const last = onPanTo.mock.calls[onPanTo.mock.calls.length - 1][0] as {
      x: number;
      y: number;
    };
    expect(Number.isFinite(last.x)).toBe(true);
    expect(Number.isFinite(last.y)).toBe(true);
    expect(last.x).not.toBe(first.x);

    fireEvent.pointerUp(minimap, { pointerId: 1, clientX: 120, clientY: 70 });
    const calls = onPanTo.mock.calls.length;
    fireEvent.pointerMove(minimap, { pointerId: 1, clientX: 150, clientY: 70 });
    expect(onPanTo.mock.calls.length).toBe(calls);
  });

  it("updates the viewport indicator geometry from transform and viewport", () => {
    const { container, rerender } = render(
      <CanvasMinimap
        nodes={nodes}
        positions={positions}
        transform={{ x: 0, y: 0, k: 1 }}
        viewport={{ width: 1000, height: 700 }}
        onPanTo={vi.fn()}
      />,
    );
    const indicator = container.querySelector(".minimap-viewport") as SVGRectElement;
    const initial = {
      x: parseFloat(indicator.getAttribute("x") ?? "0"),
      y: parseFloat(indicator.getAttribute("y") ?? "0"),
      width: parseFloat(indicator.getAttribute("width") ?? "0"),
      height: parseFloat(indicator.getAttribute("height") ?? "0"),
    };
    rerender(
      <CanvasMinimap
        nodes={nodes}
        positions={positions}
        transform={{ x: -200, y: -100, k: 2 }}
        viewport={{ width: 1000, height: 700 }}
        onPanTo={vi.fn()}
      />,
    );
    const moved = container.querySelector(".minimap-viewport") as SVGRectElement;
    const next = {
      x: parseFloat(moved.getAttribute("x") ?? "0"),
      y: parseFloat(moved.getAttribute("y") ?? "0"),
      width: parseFloat(moved.getAttribute("width") ?? "0"),
      height: parseFloat(moved.getAttribute("height") ?? "0"),
    };
    expect(next.x).not.toBeCloseTo(initial.x, 1);
    expect(next.y).not.toBeCloseTo(initial.y, 1);
    expect(next.width).toBeCloseTo(initial.width / 2);
    expect(next.height).toBeCloseTo(initial.height / 2);
  });

  it("is keyboard reachable and pans with arrow keys and Enter", () => {
    const onPanTo = vi.fn();
    render(
      <CanvasMinimap
        nodes={nodes}
        positions={positions}
        transform={transform}
        viewport={viewport}
        onPanTo={onPanTo}
      />,
    );
    const minimap = screen.getByRole("img", { name: "Map minimap" });
    expect(minimap).toHaveAttribute("tabindex", "0");
    minimap.focus();
    expect(minimap).toHaveFocus();

    fireEvent.keyDown(minimap, { key: "ArrowRight" });
    expect(onPanTo).toHaveBeenCalledTimes(1);
    const right = onPanTo.mock.calls[0][0] as { x: number; y: number };
    expect(right.x).toBeCloseTo(564);
    expect(right.y).toBeCloseTo(350);

    fireEvent.keyDown(minimap, { key: "ArrowDown" });
    const down = onPanTo.mock.calls[1][0] as { x: number; y: number };
    expect(down.x).toBeCloseTo(500);
    expect(down.y).toBeCloseTo(398);

    fireEvent.keyDown(minimap, { key: "Enter" });
    expect(onPanTo).toHaveBeenCalledTimes(3);
    const center = onPanTo.mock.calls[2][0] as { x: number; y: number };
    expect(center.x).toBeCloseTo(120);
    expect(center.y).toBeCloseTo(40);
  });

  it("stops pointer events from bubbling to the canvas", () => {
    const onParentDown = vi.fn();
    const onParentMove = vi.fn();
    render(
      <div onPointerDown={onParentDown} onPointerMove={onParentMove}>
        <CanvasMinimap
          nodes={nodes}
          positions={positions}
          transform={transform}
          viewport={viewport}
          onPanTo={vi.fn()}
        />
      </div>,
    );
    const minimap = screen.getByRole("img", { name: "Map minimap" });
    fireEvent.pointerDown(minimap, { button: 0, pointerId: 1, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(minimap, { pointerId: 1, clientX: 30, clientY: 30 });
    expect(onParentDown).not.toHaveBeenCalled();
    expect(onParentMove).not.toHaveBeenCalled();
  });
});
