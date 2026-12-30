import { useState } from "react";
import { createEvent, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { GraphCanvas } from "./GraphCanvas";
import type { NodeSummary } from "../types";

vi.mock("../api", () => ({
  api: { patchNode: vi.fn() },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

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
    pos: [0, 0],
    tags: [],
    color: "neutral",
    icon: "default",
    ...overrides,
  };
}

function renderGraph(nodes: NodeSummary[]) {
  return render(
    <GraphCanvas
      nodes={nodes}
      selectedId={null}
      graveyard
      onSelect={vi.fn()}
      onError={vi.fn()}
    />,
  );
}

describe("GraphCanvas node cards", () => {
  it("shows the note snippet and hides default active/type text", () => {
    renderGraph([
      node("n-root", { type: "idea", title: "Root idea", snippet: "A short summary of the idea." }),
      node("n-child", { title: "Other node", snippet: "More detail here." }),
    ]);

    expect(screen.getByText("A short summary of the idea.")).toBeInTheDocument();
    expect(screen.getByText("Root idea").closest(".node-card")).toHaveClass("is-center");
    const childCard = screen.getByText("Other node").closest(".node-card")!;
    expect(childCard).not.toHaveTextContent("active");
    expect(childCard.querySelector(".node-type-name")).not.toBeInTheDocument();
    expect(childCard.querySelector(".question-glyph")).not.toBeInTheDocument();
  });

  it("keeps non-default status and one type cue", () => {
    renderGraph([
      node("n-root", { type: "idea", title: "Root idea", parent: null }),
      node("n-question", {
        type: "question",
        title: "What next?",
        parent: "n-root",
        status: "rejected",
        rejected_reason: "Too vague",
      }),
    ]);

    const card = screen.getByText("What next?").closest(".node-card")!;
    expect(card).toHaveTextContent("rejected");
    expect(card.querySelector(".question-glyph")).not.toBeInTheDocument();
  });

  it("renders color and icon overrides while keeping the type icon by default", () => {
    renderGraph([
      node("n-root", { type: "idea", title: "Root idea" }),
      node("n-styled", {
        type: "concept",
        title: "Styled node",
        parent: "n-root",
        color: "red",
        icon: "flag",
      }),
    ]);

    const root = screen.getByText("Root idea").closest(".node-card")!;
    expect(root).toHaveAttribute("data-color", "neutral");
    expect(root.querySelector(".lucide-lightbulb")).toBeInTheDocument();

    const styled = screen.getByText("Styled node").closest(".node-card")!;
    expect(styled).toHaveAttribute("data-color", "red");
    expect(styled.querySelector(".lucide-flag")).toBeInTheDocument();
    expect(styled.querySelector(".lucide-circle")).not.toBeInTheDocument();
  });

  it("draws parent edges with an arrowhead outside the child card", () => {
    renderGraph([
      node("n-root", { type: "idea", title: "Root idea", pos: [0, 0] }),
      node("n-child", { title: "Child", parent: "n-root", pos: [300, 0] }),
    ]);

    const line = document.querySelector("line.edge-parent")!;
    expect(document.querySelector("marker#parent-arrow")).toBeInTheDocument();
    expect(line.getAttribute("marker-end")).toBe("url(#parent-arrow)");
    const x2 = parseFloat(line.getAttribute("x2") ?? "0");
    expect(x2).toBeLessThan(190);
    expect(x2).toBeGreaterThan(150);
  });

  it("trims vertical parent arrows to the measured child card height", async () => {
    const originalWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    const originalHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get() {
        return this.classList?.contains("node-card") ? 220 : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get() {
        if (!this.classList?.contains("node-card")) return 0;
        return this.getAttribute("aria-label")?.includes("Child") ? 200 : 160;
      },
    });
    try {
      renderGraph([
        node("n-root", { type: "idea", title: "Root idea", pos: [0, 0] }),
        node("n-child", { title: "Child", parent: "n-root", pos: [0, 300] }),
      ]);
      await waitFor(() => {
        const line = document.querySelector("line.edge-parent")!;
        const y2 = parseFloat(line.getAttribute("y2") ?? "0");
        expect(y2).toBeLessThan(205);
        expect(y2).toBeGreaterThan(180);
      });
    } finally {
      if (originalWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", originalWidth);
      else delete (HTMLElement.prototype as { offsetWidth?: unknown }).offsetWidth;
      if (originalHeight) Object.defineProperty(HTMLElement.prototype, "offsetHeight", originalHeight);
      else delete (HTMLElement.prototype as { offsetHeight?: unknown }).offsetHeight;
    }
  });
});

describe("GraphCanvas link mode", () => {
  it("routes node clicks to onLinkTarget while linking", () => {
    const onSelect = vi.fn();
    const onLinkTarget = vi.fn();
    render(
      <GraphCanvas
        nodes={[
          node("n-root", { type: "idea", title: "Root idea" }),
          node("n-child", { title: "Other node", parent: "n-root" }),
        ]}
        selectedId={null}
        graveyard
        onSelect={onSelect}
        onError={vi.fn()}
        linkSourceId="n-root"
        onLinkTarget={onLinkTarget}
      />,
    );
    const child = screen.getByText("Other node").closest(".node-card")!;
    expect(child).toHaveClass("is-link-target");
    expect(screen.getByText("Root idea").closest(".node-card")).toHaveClass("is-link-source");
    fireEvent.pointerDown(child, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(child, { pointerId: 1, clientX: 10, clientY: 10 });
    expect(onLinkTarget).toHaveBeenCalledWith("n-child");
    expect(onSelect).not.toHaveBeenCalled();

    onLinkTarget.mockClear();
    const source = screen.getByText("Root idea").closest(".node-card")!;
    fireEvent.pointerDown(source, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(source, { pointerId: 1, clientX: 10, clientY: 10 });
    expect(onLinkTarget).toHaveBeenCalledWith("n-root");
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe("GraphCanvas collapse", () => {
  it("hides descendants of collapsed nodes and toggles collapse from the node chevron", () => {
    const onSelect = vi.fn();
    const onToggleCollapse = vi.fn();
    render(
      <GraphCanvas
        nodes={[
          node("n-root", { type: "idea", title: "Root", pos: [0, 0] }),
          node("n-child", { title: "Child", parent: "n-root", pos: [300, 0] }),
          node("n-grand", { title: "Grand", parent: "n-child", pos: [600, 0] }),
        ]}
        selectedId={null}
        graveyard
        onSelect={onSelect}
        onError={vi.fn()}
        collapsedIds={new Set(["n-child"])}
        onToggleCollapse={onToggleCollapse}
      />,
    );

    expect(screen.getByText("Root")).toBeInTheDocument();
    expect(screen.getByText("Child")).toBeInTheDocument();
    expect(screen.queryByText("Grand")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Expand branch" }));
    expect(onToggleCollapse).toHaveBeenCalledWith("n-child");
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Collapse branch" }));
    expect(onToggleCollapse).toHaveBeenCalledWith("n-root");
  });

  it("hides a collapsed node and its descendants when an ancestor is also collapsed", () => {
    render(
      <GraphCanvas
        nodes={[
          node("n-root", { type: "idea", title: "Root", pos: [0, 0] }),
          node("n-child", { title: "Child", parent: "n-root", pos: [300, 0] }),
          node("n-grand", { title: "Grand", parent: "n-child", pos: [600, 0] }),
        ]}
        selectedId={null}
        graveyard
        onSelect={vi.fn()}
        onError={vi.fn()}
        collapsedIds={new Set(["n-root", "n-child"])}
        onToggleCollapse={vi.fn()}
      />,
    );

    expect(screen.getByText("Root")).toBeInTheDocument();
    expect(screen.queryByText("Child")).not.toBeInTheDocument();
    expect(screen.queryByText("Grand")).not.toBeInTheDocument();
  });

  it("does not show a collapse chevron when the only child is filtered out", () => {
    render(
      <GraphCanvas
        nodes={[
          node("n-root", { type: "idea", title: "Root", pos: [0, 0] }),
          node("n-child", {
            title: "Rejected child",
            parent: "n-root",
            status: "rejected",
            pos: [300, 0],
          }),
        ]}
        selectedId={null}
        graveyard={false}
        onSelect={vi.fn()}
        onError={vi.fn()}
        collapsedIds={new Set()}
        onToggleCollapse={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Collapse branch" })).not.toBeInTheDocument();
  });

  it("hides all descendants of a collapsed parent but keeps the parent visible", () => {
    render(
      <GraphCanvas
        nodes={[
          node("n-root", { type: "idea", title: "Root", pos: [0, 0] }),
          node("n-child", { title: "Child", parent: "n-root", pos: [300, 0] }),
          node("n-grand", { title: "Grand", parent: "n-child", pos: [600, 0] }),
        ]}
        selectedId={null}
        graveyard
        onSelect={vi.fn()}
        onError={vi.fn()}
        collapsedIds={new Set(["n-root"])}
        onToggleCollapse={vi.fn()}
      />,
    );

    expect(screen.getByText("Root")).toBeInTheDocument();
    expect(screen.queryByText("Child")).not.toBeInTheDocument();
    expect(screen.queryByText("Grand")).not.toBeInTheDocument();
  });
});

describe("GraphCanvas keyboard navigation", () => {
  function ArrowHarness({ onSelect }: { onSelect: (id: string | null) => void }) {
    const [selectedId, setSelectedId] = useState<string | null>("n-root");
    return (
      <GraphCanvas
        nodes={[
          node("n-left", { title: "Left", pos: [-300, 0] }),
          node("n-root", { type: "idea", title: "Root", pos: [0, 0] }),
          node("n-right", { title: "Right", parent: "n-root", pos: [300, 0] }),
          node("n-far", { title: "Far", parent: "n-root", pos: [600, 0] }),
          node("n-up", { title: "Up", parent: "n-root", pos: [0, -300] }),
        ]}
        selectedId={selectedId}
        graveyard
        onSelect={(id) => {
          onSelect(id);
          setSelectedId(id);
        }}
        onError={vi.fn()}
      />
    );
  }

  it("moves selection to the nearest node in the arrow direction and keeps it when none exists", () => {
    const onSelect = vi.fn();
    render(<ArrowHarness onSelect={onSelect} />);

    const rootCard = screen.getByText("Root").closest(".node-card")!;
    fireEvent.keyDown(rootCard, { key: "ArrowRight" });
    expect(onSelect).toHaveBeenCalledWith("n-right");

    onSelect.mockClear();
    fireEvent.keyDown(screen.getByText("Right").closest(".node-card")!, { key: "ArrowRight" });
    expect(onSelect).toHaveBeenCalledWith("n-far");

    onSelect.mockClear();
    const farCard = screen.getByText("Far").closest(".node-card")!;
    const event = createEvent.keyDown(farCard, { key: "ArrowRight" });
    fireEvent(farCard, event);
    expect(event.defaultPrevented).toBe(true);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("continues navigating on repeated arrow presses while the same card stays focused", () => {
    function RepeatedArrowHarness() {
      const [selectedId, setSelectedId] = useState<string | null>("n-root");
      return (
        <GraphCanvas
          nodes={[
            node("n-root", { type: "idea", title: "Root", pos: [0, 0] }),
            node("n-right", { title: "Right", parent: "n-root", pos: [300, 0] }),
            node("n-next", { title: "Next", parent: "n-right", pos: [600, 0] }),
          ]}
          selectedId={selectedId}
          graveyard
          onSelect={setSelectedId}
          onError={vi.fn()}
        />
      );
    }
    render(<RepeatedArrowHarness />);

    const focusedRoot = screen.getByText("Root").closest(".node-card")!;
    fireEvent.keyDown(focusedRoot, { key: "ArrowRight" });
    expect(screen.getByText("Right").closest(".node-card")).toHaveAttribute(
      "aria-current",
      "true",
    );
    fireEvent.keyDown(focusedRoot, { key: "ArrowRight" });
    expect(screen.getByText("Next").closest(".node-card")).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("selects the focused card with Enter or Space", () => {
    const onSelect = vi.fn();
    renderGraphWith(onSelect, [
      node("n-root", { type: "idea", title: "Root", pos: [0, 0] }),
    ]);
    const card = screen.getByText("Root").closest(".node-card")!;
    fireEvent.keyDown(card, { key: "Enter" });
    fireEvent.keyDown(card, { key: " " });
    expect(onSelect).toHaveBeenNthCalledWith(1, "n-root");
    expect(onSelect).toHaveBeenNthCalledWith(2, "n-root");
  });
});

describe("GraphCanvas multi-select", () => {
  it("toggles selection on shift-click and marks every selectedId", () => {
    const onSelect = vi.fn();
    const onToggleSelect = vi.fn();
    render(
      <GraphCanvas
        nodes={[
          node("n-root", { type: "idea", title: "Root", pos: [0, 0] }),
          node("n-child", { title: "Child", parent: "n-root", pos: [300, 0] }),
        ]}
        selectedId="n-root"
        selectedIds={new Set(["n-root", "n-child"])}
        graveyard
        onSelect={onSelect}
        onError={vi.fn()}
        onToggleSelect={onToggleSelect}
      />,
    );
    const rootCard = screen.getByText("Root").closest(".node-card")!;
    const childCard = screen.getByText("Child").closest(".node-card")!;
    expect(rootCard).toHaveClass("is-selected");
    expect(childCard).toHaveClass("is-selected");

    fireEvent.pointerDown(childCard, {
      button: 0,
      pointerId: 1,
      clientX: 10,
      clientY: 10,
      shiftKey: true,
    });
    fireEvent.pointerUp(childCard, { pointerId: 1, clientX: 10, clientY: 10 });
    expect(onToggleSelect).toHaveBeenCalledWith("n-child");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("toggles with Space and selects with Enter when a card is focused", () => {
    const onSelect = vi.fn();
    const onToggleSelect = vi.fn();
    render(
      <GraphCanvas
        nodes={[node("n-root", { type: "idea", title: "Root", pos: [0, 0] })]}
        selectedId={null}
        graveyard
        onSelect={onSelect}
        onError={vi.fn()}
        onToggleSelect={onToggleSelect}
      />,
    );
    const card = screen.getByText("Root").closest(".node-card")!;
    fireEvent.keyDown(card, { key: " " });
    expect(onToggleSelect).toHaveBeenCalledWith("n-root");
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.keyDown(card, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("n-root");
  });
});

describe("GraphCanvas minimap and presentation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(api.patchNode).mockReset();
  });

  it("renders a minimap for two visible nodes and not for one", () => {
    const { rerender } = render(
      <GraphCanvas
        nodes={[node("n-root", { type: "idea", title: "Root", pos: [0, 0] })]}
        selectedId={null}
        graveyard
        onSelect={vi.fn()}
        onError={vi.fn()}
      />,
    );
    expect(screen.queryByRole("img", { name: "Map minimap" })).not.toBeInTheDocument();

    rerender(
      <GraphCanvas
        nodes={[
          node("n-root", { title: "Root", pos: [0, 0] }),
          node("n-child", { title: "Child", parent: "n-root", pos: [300, 0] }),
        ]}
        selectedId={null}
        graveyard
        onSelect={vi.fn()}
        onError={vi.fn()}
      />,
    );
    expect(screen.getByRole("img", { name: "Map minimap" })).toBeInTheDocument();
  });

  it("pans the canvas from the minimap without selecting or changing zoom", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 1000,
      bottom: 700,
      width: 1000,
      height: 700,
      toJSON: () => ({}),
    } as DOMRect);
    const onSelect = vi.fn();
    render(
      <GraphCanvas
        nodes={[
          node("n-root", { type: "idea", title: "Root", pos: [0, 0] }),
          node("n-child", { title: "Child", parent: "n-root", pos: [600, 200] }),
        ]}
        selectedId={null}
        graveyard
        onSelect={onSelect}
        onError={vi.fn()}
      />,
    );
    const world = document.querySelector(".graph-world") as HTMLElement;
    await waitFor(() => expect(world.style.transform).not.toBe("translate(0px, 0px) scale(1)"));
    const before = world.style.transform;
    const kBefore = Number(before.match(/scale\(([\d.]+)\)/)![1]);
    const minimap = screen.getByRole("img", { name: "Map minimap" });
    fireEvent.pointerDown(minimap, { button: 0, pointerId: 1, clientX: 20, clientY: 20 });
    await waitFor(() => expect(world.style.transform).not.toBe(before));
    const after = world.style.transform;
    expect(Number(after.match(/scale\(([\d.]+)\)/)![1])).toBeCloseTo(kBefore);
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByRole("img", { name: "Map minimap" })).toBeInTheDocument();
  });

  it("hides the minimap and marks the canvas in presentation mode", () => {
    render(
      <GraphCanvas
        nodes={[
          node("n-root", { type: "idea", title: "Root", pos: [0, 0] }),
          node("n-child", { title: "Child", parent: "n-root", pos: [300, 0] }),
        ]}
        selectedId="n-root"
        graveyard
        onSelect={vi.fn()}
        onError={vi.fn()}
        presentation
      />,
    );
    expect(screen.queryByRole("img", { name: "Map minimap" })).not.toBeInTheDocument();
    const viewport = document.querySelector(".graph-viewport") as HTMLElement;
    expect(viewport).toHaveClass("is-presentation");
    expect(viewport).toHaveAttribute("tabindex", "-1");
    expect(viewport).toHaveAttribute("aria-hidden", "true");
    expect(viewport).toHaveAttribute("inert");
    expect(screen.getByText("Root").closest(".node-card")).toHaveAttribute("tabindex", "-1");
  });
});

function renderGraphWith(onSelect: (id: string | null) => void, nodes: NodeSummary[]) {
  return render(
    <GraphCanvas
      nodes={nodes}
      selectedId={null}
      graveyard
      onSelect={onSelect}
      onError={vi.fn()}
    />,
  );
}

describe("GraphCanvas focus and persistence", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(api.patchNode).mockReset();
  });

  it("runs gentle d3 motion without dragging and does not save it", async () => {
    renderGraph([node("n-root", { type: "idea", title: "Root", pos: [0, 0] })]);
    const card = screen.getByText("Root").closest(".node-card") as HTMLElement;
    await waitFor(() => expect(parseFloat(card.style.left)).not.toBe(0), {
      timeout: 1000,
    });
    expect(api.patchNode).not.toHaveBeenCalled();
  });

  it("pans a selected node into view when its position arrives after selection", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800,
      toJSON: () => ({}),
    } as DOMRect);
    const root = node("n-root", { type: "idea", title: "Root", pos: [0, 0] });
    const child = node("n-child", { title: "Child", parent: "n-root", pos: [1100, 300] });
    const { rerender } = render(
      <GraphCanvas nodes={[root]} selectedId="n-child" graveyard onSelect={vi.fn()} onError={vi.fn()} panelInset={420} />,
    );
    rerender(
      <GraphCanvas nodes={[root, child]} selectedId="n-child" graveyard onSelect={vi.fn()} onError={vi.fn()} panelInset={420} />,
    );
    await waitFor(() => {
      const world = document.querySelector(".graph-world") as HTMLElement;
      const match = world.style.transform.match(/translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/);
      expect(match).not.toBeNull();
      const [, x, , k] = match!;
      const screenX = 1100 * Number(k) + Number(x);
      expect(screenX).toBeLessThanOrEqual(780 - 32);
      expect(screenX).toBeGreaterThanOrEqual(32);
    });
  });

  it("keeps dragged positions when the position save fails", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800,
      toJSON: () => ({}),
    } as DOMRect);
    vi.mocked(api.patchNode).mockRejectedValue(new Error("disk full"));
    const onError = vi.fn();
    render(
      <GraphCanvas nodes={[node("n-root", { type: "idea", title: "Root", pos: [0, 0] })]} selectedId={null} graveyard onSelect={vi.fn()} onError={onError} />,
    );
    const card = screen.getByText("Root").closest(".node-card") as HTMLElement;
    fireEvent.pointerDown(card, { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(card, { pointerId: 1, clientX: 160, clientY: 100 });
    fireEvent.pointerUp(card, { pointerId: 1, clientX: 160, clientY: 100 });
    await waitFor(() => expect(onError).toHaveBeenCalledWith(expect.stringContaining("disk full")));
    expect(parseFloat(card.style.left)).toBeGreaterThan(10);
  });
});
