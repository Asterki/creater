import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectMode } from "./ProjectMode";
import { api } from "../api";
import type { MapRecord, NodeRecord, NodeSummary } from "../types";

vi.mock("../api", () => ({
  api: {
    getMap: vi.fn(),
    getNode: vi.fn(),
    patchMap: vi.fn(),
    patchNode: vi.fn(),
    packageMap: vi.fn(),
    deleteNode: vi.fn(),
    answerQuestion: vi.fn(),
    addNode: vi.fn(),
    linkNodes: vi.fn(),
    unlinkNodes: vi.fn(),
  },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

vi.mock("./GraphCanvas", () => ({
  GraphCanvas: ({
    nodes,
    onSelect,
    onLinkTarget,
    linkSourceId,
  }: {
    nodes: { id: string }[];
    onSelect: (id: string | null) => void;
    onLinkTarget?: (id: string) => void;
    linkSourceId?: string | null;
  }) => (
    <div>
      {nodes.map((node) => (
        <button key={node.id} onClick={() => (linkSourceId ? onLinkTarget?.(node.id) : onSelect(node.id))}>
          select {node.id}
        </button>
      ))}
    </div>
  ),
}));

vi.mock("./SidePanel", () => ({
  SidePanel: ({ onStartLink }: { onStartLink: (id: string) => void }) => (
    <button onClick={() => onStartLink("n-root")}>start link</button>
  ),
}));

vi.mock("./HermesDock", () => ({
  HermesDock: ({
    open,
    onOpenChange,
  }: {
    mapId: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }) => (
    <div data-testid="hermes-dock" data-open={open ? "true" : "false"}>
      <button onClick={() => onOpenChange(!open)}>toggle hermes</button>
    </div>
  ),
}));

const root: NodeSummary = {
  id: "n-root",
  map: "map",
  type: "idea",
  status: "active",
  title: "Root",
  snippet: "",
  parent: null,
  edges: [],
  draft: false,
  pos: null,
};

const child: NodeSummary = {
  id: "n-child",
  map: "map",
  type: "concept",
  status: "active",
  title: "Child",
  snippet: "",
  parent: "n-root",
  edges: [],
  draft: false,
  pos: null,
};

const map: MapRecord = {
  id: "map",
  title: "Map",
  status: "shaping",
  created: "2026-12-29T00:00:00Z",
  updated: "2026-12-29T00:00:00Z",
  tags: [],
  seed: "seed",
  nodes: [root, child],
};

const rootRecord: NodeRecord = {
  ...root,
  body: "Root note",
  created: "2026-12-29T00:00:00Z",
  updated: "2026-12-29T00:00:00Z",
};

describe("ProjectMode click-to-link", () => {
  beforeEach(() => {
    vi.mocked(api.getMap).mockReset().mockResolvedValue(structuredClone(map));
    vi.mocked(api.getNode).mockReset().mockResolvedValue(rootRecord);
    vi.mocked(api.linkNodes).mockReset().mockResolvedValue(structuredClone(root));
  });

  it("starts link mode, picks a target and creates the link with a relation button", async () => {
    render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByText("select n-root"));
    await waitFor(() => expect(screen.getByText("start link")).toBeInTheDocument());
    fireEvent.click(screen.getByText("start link"));
    expect(screen.getByText(/choose a node to link to/i)).toBeInTheDocument();
    fireEvent.click(screen.getByText("select n-child"));
    fireEvent.click(screen.getByRole("button", { name: "supports" }));
    await waitFor(() =>
      expect(api.linkNodes).toHaveBeenCalledWith("n-root", "n-child", "supports"),
    );
    expect(screen.queryByText(/choose a node to link to/i)).not.toBeInTheDocument();
  });

  it("cancels link mode with Escape without creating a link", async () => {
    render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByText("select n-root"));
    await waitFor(() => expect(screen.getByText("start link")).toBeInTheDocument());
    fireEvent.click(screen.getByText("start link"));
    fireEvent.click(screen.getByText("select n-child"));
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "supports" })).not.toBeInTheDocument(),
    );
    expect(api.linkNodes).not.toHaveBeenCalled();
  });
});

describe("ProjectMode Hermes dock", () => {
  beforeEach(() => {
    vi.mocked(api.getMap).mockReset().mockResolvedValue({ ...map, nodes: [] });
    vi.mocked(api.getNode).mockReset();
  });

  it("opens Hermes by default on an empty map and offers Ask Hermes", async () => {
    render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    expect(await screen.findByRole("button", { name: /ask hermes/i })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId("hermes-dock").dataset.open).toBe("true"),
    );
    expect(
      screen.queryByText(/ask the creater agent in hermes/i),
    ).not.toBeInTheDocument();
  });

  it("opens Hermes from the top bar on a map with nodes", async () => {
    vi.mocked(api.getMap).mockResolvedValue(structuredClone(map));
    render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    await waitFor(() =>
      expect(screen.getByTestId("hermes-dock").dataset.open).toBe("false"),
    );
    fireEvent.click(screen.getByRole("button", { name: /^hermes$/i }));
    await waitFor(() =>
      expect(screen.getByTestId("hermes-dock").dataset.open).toBe("true"),
    );
  });
});
