import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GraphCanvas } from "./GraphCanvas";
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
    pos: [0, 0],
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
});
