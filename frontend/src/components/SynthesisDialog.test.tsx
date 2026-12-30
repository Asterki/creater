import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SynthesisDialog } from "./SynthesisDialog";
import { api } from "../api";
import type { MapRecord, NodeSummary } from "../types";

vi.mock("../api", () => ({
  api: { synthesizeMap: vi.fn(), patchMap: vi.fn() },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

const root: NodeSummary = {
  id: "n-root",
  map: "map",
  type: "idea",
  status: "active",
  title: "Root idea",
  snippet: "",
  parent: null,
  edges: [],
  draft: false,
  pos: null,
  tags: [],
  color: "neutral",
  icon: "default",
};

const child: NodeSummary = {
  id: "n-child",
  map: "map",
  type: "concept",
  status: "committed",
  title: "Child concept",
  snippet: "",
  parent: "n-root",
  edges: [],
  draft: false,
  pos: null,
  tags: [],
  color: "neutral",
  icon: "default",
};

const rejected: NodeSummary = {
  id: "n-rejected",
  map: "map",
  type: "decision",
  status: "rejected",
  title: "Rejected path",
  snippet: "",
  parent: "n-root",
  edges: [],
  draft: false,
  pos: null,
  tags: [],
  color: "neutral",
  icon: "default",
};

const map: MapRecord = {
  id: "map",
  title: "Map",
  status: "shaping",
  created: "2026-12-29T00:00:00Z",
  updated: "2026-12-29T00:00:00Z",
  tags: [],
  outcome: "",
  seed: "seed",
  nodes: [root, child, rejected],
};

const markdown = "# Map — Brief\n\nRoot idea\n";

function renderDialog(overrides: Partial<Parameters<typeof SynthesisDialog>[0]> = {}) {
  const onOpenChange = vi.fn();
  const onChanged = vi.fn();
  const onError = vi.fn();
  render(
    <SynthesisDialog
      map={structuredClone(map)}
      open
      onOpenChange={onOpenChange}
      onChanged={onChanged}
      onError={onError}
      {...overrides}
    />,
  );
  return { onOpenChange, onChanged, onError };
}

describe("SynthesisDialog", () => {
  beforeEach(() => {
    vi.mocked(api.synthesizeMap).mockReset().mockResolvedValue({ markdown });
    vi.mocked(api.patchMap).mockReset().mockResolvedValue({} as never);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it("shows format options and checks all non-rejected nodes on open without fetching", () => {
    renderDialog();

    expect(screen.getByRole("heading", { name: "Synthesize" })).toBeInTheDocument();
    const format = screen.getByLabelText("Format") as HTMLSelectElement;
    expect(format).toHaveValue("brief");
    expect(Array.from(format.options).map((option) => option.textContent)).toEqual([
      "Brief",
      "Outline",
      "Decision memo",
      "Research summary",
    ]);

    expect(screen.getByRole("checkbox", { name: /Root idea/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Child concept/ })).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: /Rejected path/ })).not.toBeInTheDocument();
    expect(api.synthesizeMap).not.toHaveBeenCalled();
  });

  it("shows an inline alert without calling the API when nothing is selected", () => {
    renderDialog();

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.click(screen.getByRole("button", { name: "Preview synthesis" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Select at least one node.");
    expect(api.synthesizeMap).not.toHaveBeenCalled();
  });

  it("synthesizes the selected nodes and renders markdown", async () => {
    const { onChanged } = renderDialog();

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Child concept/ }));
    fireEvent.click(screen.getByRole("button", { name: "Preview synthesis" }));

    await waitFor(() =>
      expect(api.synthesizeMap).toHaveBeenCalledWith("map", {
        node_ids: ["n-child"],
        style: "brief",
      }),
    );
    expect(await screen.findByText(/# Map — Brief/)).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();
  });

  it("sends the chosen style and supports select all", async () => {
    renderDialog();

    fireEvent.change(screen.getByLabelText("Format"), { target: { value: "decision-memo" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    fireEvent.click(screen.getByRole("button", { name: "Preview synthesis" }));

    await waitFor(() =>
      expect(api.synthesizeMap).toHaveBeenCalledWith("map", {
        node_ids: ["n-root", "n-child"],
        style: "decision-memo",
      }),
    );
  });

  it("copies and downloads the generated markdown", async () => {
    const createObjectURL = vi.fn().mockReturnValue("blob:mock");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Preview synthesis" }));
    await screen.findByText(/# Map — Brief/);

    fireEvent.click(screen.getByRole("button", { name: "Copy Markdown" }));
    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(markdown),
    );

    fireEvent.click(screen.getByRole("button", { name: "Download .md" }));
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(createObjectURL.mock.calls[0][0]).toBeInstanceOf(Blob);
    expect(clickSpy).toHaveBeenCalledOnce();
    expect(clickSpy.mock.instances[0]).toHaveAttribute("download", "map.md");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock");
    clickSpy.mockRestore();
  });

  it("initializes the outcome note from the map and saves edits", async () => {
    const { onChanged } = renderDialog({
      map: { ...structuredClone(map), outcome: "Initial outcome" },
    });

    const note = screen.getByLabelText("Outcome note");
    expect(note).toHaveValue("Initial outcome");
    fireEvent.change(note, { target: { value: "Shipped it" } });
    fireEvent.click(screen.getByRole("button", { name: "Save outcome" }));

    await waitFor(() =>
      expect(api.patchMap).toHaveBeenCalledWith("map", { outcome: "Shipped it" }),
    );
    expect(onChanged).toHaveBeenCalled();
  });

  it("reports API errors", async () => {
    vi.mocked(api.synthesizeMap).mockRejectedValue(new Error("boom"));
    const { onError } = renderDialog();

    fireEvent.click(screen.getByRole("button", { name: "Preview synthesis" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
    expect(onError).toHaveBeenCalledWith("boom");
  });
});
