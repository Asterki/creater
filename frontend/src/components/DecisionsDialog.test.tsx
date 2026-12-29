import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DecisionsDialog } from "./DecisionsDialog";
import { api } from "../api";
import type { DecisionSummary } from "../types";

vi.mock("../api", () => ({
  api: { listDecisions: vi.fn() },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

const decisions: DecisionSummary[] = [
  {
    id: "n-d1",
    title: "Pick battery chemistry",
    status: "committed",
    snippet: "Lithium iron phosphate wins on safety.",
    updated: "2026-12-29T00:00:00Z",
  },
  {
    id: "n-d2",
    title: "Park supplier choice",
    status: "parked",
    snippet: "Waiting on quotes.",
    updated: "2026-12-28T00:00:00Z",
  },
];

describe("DecisionsDialog", () => {
  beforeEach(() => {
    vi.mocked(api.listDecisions).mockReset().mockResolvedValue(structuredClone(decisions));
  });

  it("loads only when open, shows status rows, and selects a node then closes", async () => {
    const onSelectNode = vi.fn();
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <DecisionsDialog
        mapId="map"
        open={false}
        onOpenChange={onOpenChange}
        onSelectNode={onSelectNode}
      />,
    );
    expect(api.listDecisions).not.toHaveBeenCalled();

    rerender(
      <DecisionsDialog
        mapId="map"
        open
        onOpenChange={onOpenChange}
        onSelectNode={onSelectNode}
      />,
    );
    expect(screen.getByRole("heading", { name: "Decisions" })).toBeInTheDocument();
    expect(await screen.findByText("Pick battery chemistry")).toBeInTheDocument();
    expect(screen.getByText("committed")).toBeInTheDocument();
    expect(screen.getByText("parked")).toBeInTheDocument();
    expect(api.listDecisions).toHaveBeenCalledWith("map");

    fireEvent.click(screen.getByRole("button", { name: /Pick battery chemistry/ }));
    expect(onSelectNode).toHaveBeenCalledWith("n-d1");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("shows an empty state and an error state", async () => {
    vi.mocked(api.listDecisions).mockResolvedValueOnce([]);
    const props = {
      mapId: "map",
      open: true,
      onOpenChange: vi.fn(),
      onSelectNode: vi.fn(),
    };
    const { rerender } = render(<DecisionsDialog {...props} />);
    expect(await screen.findByText(/no decisions yet/i)).toBeInTheDocument();

    vi.mocked(api.listDecisions).mockRejectedValueOnce(new Error("boom"));
    rerender(<DecisionsDialog {...props} mapId="other" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
  });
});
