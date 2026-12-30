import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import type { SearchResult } from "../types";
import { SearchPage } from "./SearchPage";

vi.mock("../api", () => ({
  api: {
    search: vi.fn(),
  },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

const results: SearchResult[] = [
  {
    id: "n-cooling",
    map_id: "map-alpha",
    map_title: "Alpha Map",
    title: "Battery cooling",
    snippet: "Thermal control for cells.",
    type: "idea",
    status: "active",
    tags: ["energy"],
  },
  {
    id: "n-chemistry",
    map_id: "map-beta",
    map_title: "Beta Map",
    title: "Battery chemistry",
    snippet: "Which chemistry should we try?",
    type: "question",
    status: "parked",
    tags: ["materials"],
  },
];

function renderSearch() {
  const onBack = vi.fn();
  const onOpenResult = vi.fn();
  render(<SearchPage onBack={onBack} onOpenResult={onOpenResult} />);
  return { onBack, onOpenResult };
}

describe("SearchPage", () => {
  beforeEach(() => {
    vi.mocked(api.search).mockReset().mockResolvedValue(results);
  });

  it("searches after typing, shows results with map titles, and opens a result", async () => {
    const { onBack, onOpenResult } = renderSearch();

    expect(screen.getByText("Search across your maps.")).toBeInTheDocument();
    expect(api.search).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Search ideas"), {
      target: { value: "battery" },
    });

    expect(await screen.findByText("Battery cooling")).toBeInTheDocument();
    expect(screen.getByText("Alpha Map")).toBeInTheDocument();
    expect(screen.getByText("Beta Map")).toBeInTheDocument();
    expect(screen.getByText("parked")).toBeInTheDocument();
    expect(api.search).toHaveBeenCalledWith("battery", {});

    fireEvent.click(screen.getByRole("button", { name: /Battery cooling/i }));
    expect(onOpenResult).toHaveBeenCalledWith("map-alpha", "n-cooling");

    fireEvent.click(screen.getByRole("button", { name: /back/i }));
    expect(onBack).toHaveBeenCalled();
  });

  it("offers only searchable statuses", () => {
    renderSearch();
    const options = Array.from((screen.getByLabelText("Status") as HTMLSelectElement).options).map(
      (option) => option.value,
    );
    expect(options).toEqual(["", "active", "answered", "parked", "committed"]);
  });

  it("re-runs the search with the status filter", async () => {
    renderSearch();
    fireEvent.change(screen.getByLabelText("Search ideas"), {
      target: { value: "battery" },
    });
    await screen.findByText("Battery cooling");

    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "parked" },
    });

    await waitFor(() =>
      expect(api.search).toHaveBeenLastCalledWith("battery", { status: "parked" }),
    );
  });

  it("submits immediately with the Search button", async () => {
    renderSearch();
    fireEvent.change(screen.getByLabelText("Search ideas"), {
      target: { value: "battery" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    expect(api.search).toHaveBeenCalledWith("battery", {});
    expect(await screen.findByText("Battery cooling")).toBeInTheDocument();
  });

  it("keeps the prompt and never calls the API for a blank query", async () => {
    renderSearch();
    fireEvent.change(screen.getByLabelText("Search ideas"), {
      target: { value: "   " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(api.search).not.toHaveBeenCalled();
    expect(screen.getByText("Search across your maps.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows No matches when the search returns nothing", async () => {
    vi.mocked(api.search).mockResolvedValueOnce([]);
    renderSearch();
    fireEvent.change(screen.getByLabelText("Search ideas"), {
      target: { value: "unfindable" },
    });

    expect(await screen.findByText("No matches.")).toBeInTheDocument();
  });

  it("shows an error when the search fails", async () => {
    vi.mocked(api.search).mockRejectedValueOnce(new Error("Search unavailable."));
    renderSearch();
    fireEvent.change(screen.getByLabelText("Search ideas"), {
      target: { value: "battery" },
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("Search unavailable.");
  });
});
