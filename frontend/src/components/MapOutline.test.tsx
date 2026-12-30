import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MapOutline } from "./MapOutline";
import type { MapRecord, NodeSummary } from "../types";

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

function mapWith(nodes: NodeSummary[]): MapRecord {
  return {
    id: "map",
    title: "Map",
    status: "shaping",
    created: "2026-12-29T00:00:00Z",
    updated: "2026-12-29T00:00:00Z",
    tags: [],
    outcome: "",
    seed: "",
    nodes,
  };
}

describe("MapOutline", () => {
  it("renders indented rows with icons and child counts, selects rows and toggles collapse", () => {
    const onSelect = vi.fn();
    const onToggleCollapse = vi.fn();
    render(
      <MapOutline
        map={mapWith([
          node("n-root", { type: "idea", title: "Root" }),
          node("n-child", { title: "Child", parent: "n-root" }),
          node("n-sibling", { title: "Sibling", parent: "n-root" }),
        ])}
        selectedId={null}
        onSelect={onSelect}
        collapsedIds={new Set()}
        onToggleCollapse={onToggleCollapse}
      />,
    );

    const rootRow = screen.getByText("Root").closest(".outline-row") as HTMLElement;
    const childRow = screen.getByText("Child").closest(".outline-row") as HTMLElement;
    expect(parseFloat(childRow.style.paddingLeft)).toBeGreaterThan(
      parseFloat(rootRow.style.paddingLeft),
    );
    expect(rootRow.querySelector(".outline-type-icon svg")).toBeInTheDocument();
    expect(rootRow).toHaveTextContent("2");

    fireEvent.click(screen.getByText("Child").closest("button")!);
    expect(onSelect).toHaveBeenCalledWith("n-child");

    fireEvent.click(screen.getByRole("button", { name: "Collapse branch" }));
    expect(onToggleCollapse).toHaveBeenCalledWith("n-root");
  });

  it("hides descendants of collapsed nodes and offers expand", () => {
    render(
      <MapOutline
        map={mapWith([
          node("n-root", { type: "idea", title: "Root" }),
          node("n-child", { title: "Child", parent: "n-root" }),
          node("n-grand", { title: "Grand", parent: "n-child" }),
        ])}
        selectedId="n-child"
        onSelect={vi.fn()}
        collapsedIds={new Set(["n-root"])}
        onToggleCollapse={vi.fn()}
      />,
    );

    expect(screen.getByText("Root")).toBeInTheDocument();
    expect(screen.queryByText("Child")).not.toBeInTheDocument();
    expect(screen.queryByText("Grand")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand branch" })).toBeInTheDocument();
  });

  it("renders cyclic parent data without looping", () => {
    render(
      <MapOutline
        map={mapWith([
          node("n-a", { title: "A", parent: "n-b" }),
          node("n-b", { title: "B", parent: "n-a" }),
        ])}
        selectedId={null}
        onSelect={vi.fn()}
        collapsedIds={new Set()}
        onToggleCollapse={vi.fn()}
      />,
    );

    expect(screen.getByText("A")).toBeInTheDocument();
    expect(screen.getByText("B")).toBeInTheDocument();
  });
});
