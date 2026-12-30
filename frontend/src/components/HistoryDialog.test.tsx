import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HistoryDialog } from "./HistoryDialog";
import { api } from "../api";
import type { MapSnapshot, SnapshotDiff } from "../types";

vi.mock("../api", () => ({
  api: {
    listSnapshots: vi.fn(),
    createSnapshot: vi.fn(),
    restoreSnapshot: vi.fn(),
    compareSnapshot: vi.fn(),
  },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

const snapshots: MapSnapshot[] = [
  {
    id: "20261229T120000000000Z",
    label: "Before refactor",
    created: "2026-12-29T12:00:00Z",
    node_count: 4,
  },
  {
    id: "20261228T120000000000Z",
    label: "Checkpoint",
    created: "2026-12-28T12:00:00Z",
    node_count: 2,
  },
];

function renderDialog(overrides: Partial<Parameters<typeof HistoryDialog>[0]> = {}) {
  const onOpenChange = vi.fn();
  const onRestored = vi.fn();
  const onError = vi.fn();
  const view = render(
    <HistoryDialog
      mapId="map"
      open
      onOpenChange={onOpenChange}
      onRestored={onRestored}
      onError={onError}
      {...overrides}
    />,
  );
  return { onOpenChange, onRestored, onError, ...view };
}

describe("HistoryDialog", () => {
  beforeEach(() => {
    vi.mocked(api.listSnapshots).mockReset().mockResolvedValue(structuredClone(snapshots));
    vi.mocked(api.createSnapshot).mockReset();
    vi.mocked(api.restoreSnapshot).mockReset();
    vi.mocked(api.compareSnapshot).mockReset();
  });

  it("loads checkpoints only when open and shows label, created and node count", async () => {
    const { rerender } = render(
      <HistoryDialog
        mapId="map"
        open={false}
        onOpenChange={vi.fn()}
        onRestored={vi.fn()}
        onError={vi.fn()}
      />,
    );
    expect(api.listSnapshots).not.toHaveBeenCalled();

    rerender(
      <HistoryDialog
        mapId="map"
        open
        onOpenChange={vi.fn()}
        onRestored={vi.fn()}
        onError={vi.fn()}
      />,
    );

    expect(screen.getByRole("heading", { name: "History" })).toBeInTheDocument();
    expect(await screen.findByText("Before refactor")).toBeInTheDocument();
    expect(screen.getByText("Checkpoint")).toBeInTheDocument();
    expect(screen.getByText("2026-12-29T12:00:00Z")).toBeInTheDocument();
    expect(screen.getByText("4 nodes")).toBeInTheDocument();
    expect(screen.getByText("2 nodes")).toBeInTheDocument();
    expect(api.listSnapshots).toHaveBeenCalledWith("map");
  });

  it("saves a checkpoint with the trimmed label and reloads the list", async () => {
    const created: MapSnapshot = {
      id: "20261229T130000000000Z",
      label: "Before refactor",
      created: "2026-12-29T13:00:00Z",
      node_count: 4,
    };
    vi.mocked(api.createSnapshot).mockResolvedValue(created);
    renderDialog();
    await screen.findByText("Before refactor");

    fireEvent.change(screen.getByLabelText("Checkpoint label"), {
      target: { value: "  Before refactor  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save checkpoint" }));

    await waitFor(() =>
      expect(api.createSnapshot).toHaveBeenCalledWith("map", "Before refactor"),
    );
    await waitFor(() => expect(api.listSnapshots).toHaveBeenCalledTimes(2));
  });

  it("confirms restore before calling the API and refreshes on success", async () => {
    vi.mocked(api.restoreSnapshot).mockResolvedValue({} as never);
    const { onRestored, onError } = renderDialog();
    await screen.findByText("Before refactor");

    fireEvent.click(screen.getAllByRole("button", { name: "Restore" })[0]);
    const confirmDialog = screen.getByRole("alertdialog");
    expect(confirmDialog).toBeInTheDocument();
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Cancel" }));
    expect(api.restoreSnapshot).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Restore" })[0]);
    const secondDialog = screen.getByRole("alertdialog");
    fireEvent.click(within(secondDialog).getByRole("button", { name: "Restore" }));

    await waitFor(() =>
      expect(api.restoreSnapshot).toHaveBeenCalledWith("map", snapshots[0].id),
    );
    await waitFor(() => expect(onRestored).toHaveBeenCalledOnce());
    await waitFor(() => expect(api.listSnapshots).toHaveBeenCalledTimes(2));
    expect(onError).not.toHaveBeenCalled();
  });

  it("shows an inline error and notifies on checkpoint failure", async () => {
    vi.mocked(api.createSnapshot).mockRejectedValue(new Error("disk full"));
    const { onError } = renderDialog();
    await screen.findByText("Before refactor");

    fireEvent.click(screen.getByRole("button", { name: "Save checkpoint" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
    expect(onError).toHaveBeenCalledWith("disk full");
  });

  it("compares a checkpoint and shows added, removed, and changed sections", async () => {
    const nodeFields = {
      map: "map",
      type: "concept" as const,
      status: "active" as const,
      parent: null,
      edges: [],
      draft: false,
      pos: null,
      tags: [],
      color: "neutral" as const,
      icon: "default" as const,
      body: "",
      created: "2026-12-29T12:00:00Z",
      updated: "2026-12-29T12:00:00Z",
    };
    const diff: SnapshotDiff = {
      added: [{ id: "n-aaa111", title: "Added node", ...nodeFields }],
      removed: [{ id: "n-bbb222", title: "Removed node", ...nodeFields }],
      changed: [
        { id: "n-ccc333", title: "Changed title", fields: ["title", "body"] },
      ],
    };
    vi.mocked(api.compareSnapshot).mockResolvedValue(diff);
    const { onError } = renderDialog();
    await screen.findByText("Before refactor");

    fireEvent.click(screen.getAllByRole("button", { name: "Compare" })[0]);

    await waitFor(() =>
      expect(api.compareSnapshot).toHaveBeenCalledWith("map", snapshots[0].id),
    );
    expect(screen.getByRole("heading", { name: "Added" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Removed" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Changed" })).toBeInTheDocument();
    expect(await screen.findByText("Added node")).toBeInTheDocument();
    expect(screen.getByText("Removed node")).toBeInTheDocument();
    expect(screen.getByText("Changed title")).toBeInTheDocument();
    expect(screen.getByText(/title, body/)).toBeInTheDocument();
    expect(onError).not.toHaveBeenCalled();
  });

  it("shows compare loading and inline errors", async () => {
    let resolveCompare: (value: SnapshotDiff) => void = () => undefined;
    vi.mocked(api.compareSnapshot).mockReturnValueOnce(
      new Promise<SnapshotDiff>((resolve) => {
        resolveCompare = resolve;
      }),
    );
    const { onError } = renderDialog();
    await screen.findByText("Before refactor");

    fireEvent.click(screen.getAllByRole("button", { name: "Compare" })[0]);
    expect(screen.getByText(/comparing/i)).toBeInTheDocument();
    resolveCompare({
      added: [],
      removed: [],
      changed: [{ id: "n-ccc333", title: "Changed title", fields: ["title"] }],
    });
    expect(await screen.findByText("Changed title")).toBeInTheDocument();

    vi.mocked(api.compareSnapshot).mockRejectedValueOnce(new Error("snapshot gone"));
    fireEvent.click(screen.getAllByRole("button", { name: "Compare" })[0]);
    expect(await screen.findByRole("alert")).toHaveTextContent("snapshot gone");
    expect(onError).toHaveBeenCalledWith("snapshot gone");
  });
});
