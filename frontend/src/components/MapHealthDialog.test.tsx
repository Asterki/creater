import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MapHealthDialog } from "./MapHealthDialog";
import { api, type MapHealth } from "../api";

vi.mock("../api", () => ({
  api: { getMapHealth: vi.fn() },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

const health: MapHealth = {
  open_questions: [
    { id: "n-q", title: "Which way?", type: "question", status: "active", snippet: "" },
  ],
  orphans: [
    { id: "n-o", title: "Alone", type: "concept", status: "active", snippet: "No links" },
  ],
  contradictions: [
    {
      left: { id: "n-a", title: "Alpha", type: "concept", status: "active", snippet: "A" },
      right: { id: "n-b", title: "Beta", type: "concept", status: "active", snippet: "B" },
      reason: "Supports and opposes each other",
    },
  ],
};

describe("MapHealthDialog", () => {
  beforeEach(() => {
    vi.mocked(api.getMapHealth).mockReset().mockResolvedValue(structuredClone(health));
  });

  it("renders counts and a contradiction row, then selects a node and closes", async () => {
    const onSelectNode = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <MapHealthDialog
        mapId="map"
        open
        onOpenChange={onOpenChange}
        onSelectNode={onSelectNode}
      />,
    );

    expect(screen.getByRole("heading", { name: "Map health" })).toBeInTheDocument();
    expect(await screen.findByText("Supports and opposes each other")).toBeInTheDocument();
    expect(api.getMapHealth).toHaveBeenCalledWith("map");

    fireEvent.click(screen.getByRole("button", { name: "Alpha" }));
    expect(onSelectNode).toHaveBeenCalledWith("n-a");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
