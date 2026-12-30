import { useEffect } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectMode } from "./ProjectMode";
import { api } from "../api";
import type { MapRecord, NodeRecord, NodeSummary } from "../types";

const noteMocks = vi.hoisted(() => ({ flush: vi.fn() }));

vi.mock("../api", () => ({
  api: {
    getMap: vi.fn(),
    getNode: vi.fn(),
    patchMap: vi.fn(),
    patchNode: vi.fn(),
    packageMap: vi.fn(),
    forkMap: vi.fn(),
    deleteNode: vi.fn(),
    answerQuestion: vi.fn(),
    addNode: vi.fn(),
    linkNodes: vi.fn(),
    unlinkNodes: vi.fn(),
    synthesizeMap: vi.fn(),
    listSnapshots: vi.fn(),
    createSnapshot: vi.fn(),
    restoreSnapshot: vi.fn(),
    compareSnapshot: vi.fn(),
    undoMap: vi.fn(),
    redoMap: vi.fn(),
  },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

vi.mock("./GraphCanvas", () => ({
  GraphCanvas: ({
    nodes,
    selectedId,
    selectedIds,
    onSelect,
    onToggleSelect,
    onLinkTarget,
    linkSourceId,
    presentation,
  }: {
    nodes: { id: string }[];
    selectedId?: string | null;
    selectedIds?: Set<string>;
    onSelect: (id: string | null) => void;
    onToggleSelect?: (id: string) => void;
    onLinkTarget?: (id: string) => void;
    linkSourceId?: string | null;
    presentation?: boolean;
  }) => {
    useEffect(() => {
      if (presentation) (document.activeElement as HTMLElement | null)?.blur();
    }, [presentation]);
    return (
    <div
      data-testid="graph-canvas"
      data-selected-id={selectedId ?? ""}
      data-selected-ids={Array.from(selectedIds ?? []).join(",")}
      data-presentation={presentation ? "true" : "false"}
    >
      {nodes.map((node) => (
        <span key={node.id}>
          <button onClick={() => (linkSourceId ? onLinkTarget?.(node.id) : onSelect(node.id))}>
            select {node.id}
          </button>
          {onToggleSelect && (
            <button onClick={() => onToggleSelect(node.id)}>toggle {node.id}</button>
          )}
        </span>
      ))}
    </div>
    );
  },
}));

vi.mock("./SidePanel", () => ({
  SidePanel: ({
    nodeId,
    node,
    onStartLink,
    onEditNote,
    onThinkingMove,
    presentation,
  }: {
    nodeId: string;
    node: NodeRecord | null;
    onStartLink: (id: string) => void;
    onEditNote: (id: string) => void;
    onThinkingMove: (moveId: string) => void;
    presentation?: boolean;
  }) => (
    <div
      data-testid="side-panel"
      data-node-id={nodeId}
      data-presentation={presentation ? "true" : "false"}
      className={presentation ? "is-presentation-hidden" : undefined}
    >
      <button onClick={() => onStartLink(nodeId)}>start link</button>
      <button onClick={() => onEditNote("n-root")}>edit note</button>
      {node && <button onClick={() => onThinkingMove("expand")}>node expand</button>}
    </div>
  ),
}));

vi.mock("./NoteEditorPage", () => ({
  NoteEditorPage: ({
    registerFlush,
    presentation,
  }: {
    registerFlush?: (flush: (() => Promise<boolean>) | null) => void;
    presentation?: boolean;
  }) => {
    useEffect(() => {
      registerFlush?.(() => noteMocks.flush());
      return () => registerFlush?.(null);
    }, [registerFlush]);
    return (
      <div
        data-testid="note-editor"
        data-presentation={presentation ? "true" : "false"}
        className={presentation ? "is-presentation-hidden" : undefined}
        aria-hidden={presentation || undefined}
      >
        Note editor
      </div>
    );
  },
}));

vi.mock("./HermesDock", () => ({
  HermesDock: ({
    open,
    onOpenChange,
    promptRequest,
  }: {
    mapId: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    promptRequest?: { id: number; text: string } | null;
  }) => (
    <div data-testid="hermes-dock" data-open={open ? "true" : "false"}>
      <textarea
        aria-label="Hermes prompt"
        readOnly
        value={promptRequest?.text ?? ""}
      />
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
  tags: [],
  color: "neutral",
  icon: "default",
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
        onOpenMap={vi.fn()}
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

  it("offers sentence-case labels for richer relations", async () => {
    render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        onOpenMap={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByText("select n-root"));
    await waitFor(() => expect(screen.getByText("start link")).toBeInTheDocument());
    fireEvent.click(screen.getByText("start link"));
    fireEvent.click(screen.getByText("select n-child"));
    expect(screen.getByRole("button", { name: "leads to" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "related to" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "opposes" }));
    await waitFor(() =>
      expect(api.linkNodes).toHaveBeenCalledWith("n-root", "n-child", "opposes"),
    );
  });

  it("submits only one link when a relation button is double-clicked", async () => {
    let resolveLink: (value: NodeSummary) => void = () => undefined;
    vi.mocked(api.linkNodes).mockReturnValueOnce(
      new Promise<NodeSummary>((resolve) => {
        resolveLink = resolve;
      }),
    );
    render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        onOpenMap={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByText("select n-root"));
    await waitFor(() => expect(screen.getByText("start link")).toBeInTheDocument());
    fireEvent.click(screen.getByText("start link"));
    fireEvent.click(screen.getByText("select n-child"));
    const supports = screen.getByRole("button", { name: "supports" });
    fireEvent.click(supports);
    fireEvent.click(supports);
    expect(api.linkNodes).toHaveBeenCalledTimes(1);
    resolveLink(structuredClone(root));
    await waitFor(() => expect(screen.queryByRole("button", { name: "supports" })).not.toBeInTheDocument());
  });

  it("cancels link mode with Escape without creating a link", async () => {
    render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        onOpenMap={vi.fn()}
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
        onOpenMap={vi.fn()}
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
        onOpenMap={vi.fn()}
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

describe("ProjectMode thinking moves", () => {
  beforeEach(() => {
    vi.mocked(api.getMap)
      .mockReset()
      .mockResolvedValue(structuredClone({ ...map, title: "Launch Plan" }));
    vi.mocked(api.getNode).mockReset().mockResolvedValue(rootRecord);
  });

  it("opens the Think menu and prefills Hermes with a map move without sending", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        onOpenMap={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    const think = screen.getByRole("button", { name: /^think$/i });
    expect(think).toHaveAttribute("aria-haspopup", "menu");
    fireEvent.click(think);
    const menu = screen.getByRole("menu");
    expect(menu).toBeInTheDocument();
    expect(menu).toHaveClass("thinking-menu");
    expect(menu.style.borderRadius).toBe("");
    expect(menu.style.boxShadow).toBe("");
    fireEvent.click(screen.getByRole("menuitem", { name: /find gaps/i }));

    const input = screen.getByLabelText("Hermes prompt") as HTMLTextAreaElement;
    expect(input.value).toContain("Launch Plan");
    expect(input.value).toContain("Find gaps");
    await waitFor(() =>
      expect(screen.getByTestId("hermes-dock").dataset.open).toBe("true"),
    );
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("prefills Hermes with node context for node moves", async () => {
    render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        onOpenMap={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByText("select n-root"));
    await waitFor(() => expect(screen.getByRole("button", { name: /node expand/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /node expand/i }));
    const input = screen.getByLabelText("Hermes prompt") as HTMLTextAreaElement;
    expect(input.value).toContain("Launch Plan");
    expect(input.value).toContain("n-root");
    expect(input.value).toContain("Root");
    expect(input.value).toContain("Expand");
  });

  it("closes the Think menu on Escape and outside click", async () => {
    render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        onOpenMap={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /^think$/i }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^think$/i }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});

describe("ProjectMode exit guard", () => {
  beforeEach(() => {
    vi.mocked(api.getMap).mockReset().mockResolvedValue(structuredClone(map));
    vi.mocked(api.getNode).mockReset().mockResolvedValue(rootRecord);
    noteMocks.flush.mockReset();
  });

  async function openEditor() {
    render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={exitSpy}
        onOpenMap={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByText("select n-root"));
    await waitFor(() => expect(screen.getByRole("button", { name: /edit note/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /edit note/i }));
    await waitFor(() => expect(screen.getByTestId("note-editor")).toBeInTheDocument());
  }

  const exitSpy = vi.fn();

  it("flushes the open editor before exiting and stays open on failure", async () => {
    exitSpy.mockReset();
    noteMocks.flush.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await openEditor();
    fireEvent.click(screen.getByRole("button", { name: /all maps/i }));
    await waitFor(() => expect(noteMocks.flush).toHaveBeenCalledTimes(1));
    expect(exitSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId("note-editor")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /all maps/i }));
    await waitFor(() => expect(noteMocks.flush).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(exitSpy).toHaveBeenCalledOnce());
  });

  it("flushes on browser back and restores the history entry if saving fails", async () => {
    exitSpy.mockReset();
    noteMocks.flush.mockResolvedValue(false);
    const pushSpy = vi.spyOn(window.history, "pushState");
    await openEditor();
    fireEvent(window, new PopStateEvent("popstate"));
    await waitFor(() => expect(noteMocks.flush).toHaveBeenCalled());
    expect(exitSpy).not.toHaveBeenCalled();
    expect(pushSpy).toHaveBeenCalledWith({ createrProject: true }, "");
    pushSpy.mockRestore();
  });
});

describe("ProjectMode synthesis", () => {
  beforeEach(() => {
    vi.mocked(api.getMap).mockReset().mockResolvedValue(structuredClone(map));
    vi.mocked(api.getNode).mockReset().mockResolvedValue(rootRecord);
  });

  it("opens the synthesize dialog from the top bar", async () => {
    render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        onOpenMap={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /^synthesize$/i }));
    expect(screen.getByRole("heading", { name: "Synthesize" })).toBeInTheDocument();
  });
});

describe("ProjectMode initial node selection", () => {
  beforeEach(() => {
    vi.mocked(api.getMap).mockReset().mockResolvedValue(structuredClone(map));
    vi.mocked(api.getNode).mockReset().mockResolvedValue(rootRecord);
  });

  function renderProject(initialNodeId?: string) {
    return render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        initialNodeId={initialNodeId}
        onExit={vi.fn()}
        onOpenMap={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
  }

  it("selects an existing initial node after the map loads", async () => {
    renderProject("n-child");

    await waitFor(() =>
      expect(screen.getByTestId("graph-canvas")).toHaveAttribute("data-selected-id", "n-child"),
    );
    expect(screen.getByTestId("side-panel")).toHaveAttribute("data-node-id", "n-child");
    expect(api.getNode).toHaveBeenCalledWith("n-child");
  });

  it("leaves selection empty without error for an unknown initial node", async () => {
    renderProject("n-missing");

    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    expect(screen.getByTestId("graph-canvas")).toHaveAttribute("data-selected-id", "");
    expect(screen.queryByTestId("side-panel")).not.toBeInTheDocument();
    expect(api.getNode).not.toHaveBeenCalled();
  });

  it("does not select a rejected initial node", async () => {
    vi.mocked(api.getMap).mockResolvedValue(
      structuredClone({ ...map, nodes: [{ ...child, status: "rejected" as const }] }),
    );
    renderProject("n-child");

    await waitFor(() => expect(screen.getByText("select n-child")).toBeInTheDocument());
    expect(screen.queryByTestId("side-panel")).not.toBeInTheDocument();
    expect(api.getNode).not.toHaveBeenCalled();
  });

  it("does not reselect the initial node when the map refreshes", async () => {
    const { rerender } = renderProject("n-child");
    await waitFor(() =>
      expect(screen.getByTestId("side-panel")).toHaveAttribute("data-node-id", "n-child"),
    );

    fireEvent.click(screen.getByText("select n-root"));
    await waitFor(() =>
      expect(screen.getByTestId("side-panel")).toHaveAttribute("data-node-id", "n-root"),
    );

    rerender(
      <ProjectMode
        mapId="map"
        eventTick={1}
        initialNodeId="n-child"
        onExit={vi.fn()}
        onOpenMap={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    await waitFor(() => expect(api.getMap).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("side-panel")).toHaveAttribute("data-node-id", "n-root");
  });
});

describe("ProjectMode history", () => {
  beforeEach(() => {
    vi.mocked(api.getMap).mockReset().mockResolvedValue(structuredClone(map));
    vi.mocked(api.getNode).mockReset().mockResolvedValue(rootRecord);
    vi.mocked(api.listSnapshots).mockReset().mockResolvedValue([]);
  });

  it("opens the history dialog from the top bar", async () => {
    render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        onOpenMap={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /^history$/i }));
    expect(screen.getByRole("heading", { name: "History" })).toBeInTheDocument();
    await waitFor(() => expect(api.listSnapshots).toHaveBeenCalledWith("map"));
  });
});

describe("ProjectMode fork", () => {
  beforeEach(() => {
    vi.mocked(api.getMap).mockReset().mockResolvedValue(structuredClone(map));
    vi.mocked(api.getNode).mockReset().mockResolvedValue(rootRecord);
    vi.mocked(api.forkMap).mockReset();
  });

  it("forks the map and opens the new map", async () => {
    const onOpenMap = vi.fn();
    vi.mocked(api.forkMap).mockResolvedValue(
      structuredClone({ ...map, id: "map-fork", title: "Map fork" }),
    );
    render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        onOpenMap={onOpenMap}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /^fork$/i }));
    await waitFor(() => expect(api.forkMap).toHaveBeenCalledWith("map"));
    await waitFor(() => expect(onOpenMap).toHaveBeenCalledWith("map-fork"));
  });

  it("shows a toast error and stays on fork failure", async () => {
    const onOpenMap = vi.fn();
    vi.mocked(api.forkMap).mockRejectedValue(new Error("disk full"));
    render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        onOpenMap={onOpenMap}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /^fork$/i }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/disk full/i);
    expect(onOpenMap).not.toHaveBeenCalled();
    expect(screen.getByText("select n-root")).toBeInTheDocument();
  });
});

describe("ProjectMode outline and collapse", () => {
  beforeEach(() => {
    vi.mocked(api.getMap).mockReset().mockResolvedValue(structuredClone(map));
    vi.mocked(api.getNode).mockReset().mockResolvedValue(rootRecord);
  });

  function renderProject() {
    return render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        onOpenMap={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
  }

  it("toggles the outline panel from the top bar and the o shortcut", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /^outline$/i }));
    expect(screen.getByRole("navigation", { name: /map outline/i })).toBeInTheDocument();
    expect(screen.queryByTestId("graph-canvas")).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "o" });
    expect(screen.getByTestId("graph-canvas")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "o" });
    expect(screen.getByRole("navigation", { name: /map outline/i })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "o", ctrlKey: true });
    fireEvent.keyDown(window, { key: "o", metaKey: true });
    fireEvent.keyDown(window, { key: "o", altKey: true });
    fireEvent.keyDown(window, { key: "O", shiftKey: true });
    fireEvent.keyDown(screen.getByLabelText("Hermes prompt"), { key: "o" });
    expect(screen.getByRole("navigation", { name: /map outline/i })).toBeInTheDocument();
  });

  it("ignores o before map data loads and while presentation is active", async () => {
    vi.mocked(api.getMap).mockReturnValue(new Promise<MapRecord>(() => undefined));
    const { unmount } = renderProject();
    fireEvent.keyDown(window, { key: "o" });
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: /map outline/i })).not.toBeInTheDocument();
    unmount();

    vi.mocked(api.getMap).mockReset().mockResolvedValue(structuredClone(map));
    renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.keyDown(window, { key: "p" });
    expect(screen.getByRole("button", { name: "Exit presentation" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "o" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByTestId("graph-canvas")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: /map outline/i })).not.toBeInTheDocument();
  });

  it("moves selection to the visible ancestor when a selected node is collapsed", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /^outline$/i }));

    fireEvent.click(screen.getByText("Child").closest("button")!);
    await waitFor(() =>
      expect(screen.getByTestId("side-panel")).toHaveAttribute("data-node-id", "n-child"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Collapse branch" }));
    await waitFor(() =>
      expect(screen.getByTestId("side-panel")).toHaveAttribute("data-node-id", "n-root"),
    );
    expect(screen.queryByText("Child")).not.toBeInTheDocument();
  });

  it("cancels link mode when the link source is hidden by collapse", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /^outline$/i }));
    fireEvent.click(screen.getByText("Child").closest("button")!);
    await waitFor(() =>
      expect(screen.getByTestId("side-panel")).toHaveAttribute("data-node-id", "n-child"),
    );
    fireEvent.click(screen.getByRole("button", { name: /start link/i }));
    expect(screen.getByText(/choose a node to link to/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Collapse branch" }));
    await waitFor(() =>
      expect(screen.queryByText(/choose a node to link to/i)).not.toBeInTheDocument(),
    );
  });

  it("resets collapse state when the map changes", async () => {
    vi.mocked(api.getMap)
      .mockResolvedValueOnce(structuredClone(map))
      .mockResolvedValue(structuredClone({ ...map, id: "map-2", title: "Map 2" }));
    const { rerender } = renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /^outline$/i }));
    fireEvent.click(screen.getByRole("button", { name: "Collapse branch" }));
    expect(screen.queryByText("Child")).not.toBeInTheDocument();

    rerender(
      <ProjectMode
        mapId="map-2"
        eventTick={0}
        onExit={vi.fn()}
        onOpenMap={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText("Child")).toBeInTheDocument());
  });
});

describe("ProjectMode undo and redo", () => {
  beforeEach(() => {
    vi.mocked(api.getMap).mockReset().mockResolvedValue(structuredClone(map));
    vi.mocked(api.getNode).mockReset().mockResolvedValue(rootRecord);
    vi.mocked(api.undoMap).mockReset().mockResolvedValue(structuredClone(map));
    vi.mocked(api.redoMap).mockReset().mockResolvedValue(structuredClone(map));
  });

  function renderProject() {
    return render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        onOpenMap={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
  }

  it("calls undo and redo from the top bar buttons", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /^undo$/i }));
    await waitFor(() => expect(api.undoMap).toHaveBeenCalledWith("map"));
    fireEvent.click(screen.getByRole("button", { name: /^redo$/i }));
    await waitFor(() => expect(api.redoMap).toHaveBeenCalledWith("map"));
  });

  it("supports Ctrl/Cmd+Z and Shift+Ctrl/Cmd+Z shortcuts", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());

    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    await waitFor(() => expect(api.undoMap).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(window, { key: "z", metaKey: true });
    await waitFor(() => expect(api.undoMap).toHaveBeenCalledTimes(2));
    fireEvent.keyDown(window, { key: "z", ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(api.redoMap).toHaveBeenCalledWith("map"));
    fireEvent.keyDown(window, { key: "Z", metaKey: true, shiftKey: true });
    await waitFor(() => expect(api.redoMap).toHaveBeenCalledTimes(2));
  });

  it("ignores shortcuts while typing in a textarea or when the note editor is open", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());

    const textarea = screen.getByLabelText("Hermes prompt");
    const typingEvent = new KeyboardEvent("keydown", {
      key: "z",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    textarea.dispatchEvent(typingEvent);
    expect(typingEvent.defaultPrevented).toBe(false);
    expect(api.undoMap).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("select n-root"));
    await waitFor(() => expect(screen.getByRole("button", { name: /edit note/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /edit note/i }));
    await waitFor(() => expect(screen.getByTestId("note-editor")).toBeInTheDocument());
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(api.undoMap).not.toHaveBeenCalled();
  });

  it("shows a toast when undo is empty", async () => {
    vi.mocked(api.undoMap).mockRejectedValue(new Error("Nothing to undo"));
    renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /^undo$/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing to undo");
  });
});

describe("ProjectMode bulk actions", () => {
  const grandchild: NodeSummary = {
    ...child,
    id: "n-grand",
    title: "Grand",
    parent: "n-child",
  };
  const leaf: NodeSummary = {
    ...child,
    id: "n-leaf",
    title: "Leaf",
    parent: "n-root",
  };
  const treeMap: MapRecord = {
    ...map,
    nodes: [root, child, grandchild, leaf],
  };

  beforeEach(() => {
    vi.mocked(api.getMap).mockReset().mockResolvedValue(structuredClone(treeMap));
    vi.mocked(api.getNode).mockReset().mockResolvedValue(rootRecord);
    vi.mocked(api.patchNode).mockReset().mockResolvedValue(rootRecord);
    vi.mocked(api.deleteNode).mockReset().mockResolvedValue({ deleted: "n-leaf" });
  });

  function renderProject() {
    return render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        onOpenMap={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
  }

  it("shows the bulk bar for multiple selected nodes and patches both on Set parked", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("toggle n-root")).toBeInTheDocument());

    fireEvent.click(screen.getByText("toggle n-root"));
    fireEvent.click(screen.getByText("toggle n-child"));
    expect(screen.getByRole("toolbar", { name: /bulk actions/i })).toBeInTheDocument();
    expect(screen.getByTestId("graph-canvas")).toHaveAttribute(
      "data-selected-ids",
      "n-root,n-child",
    );

    fireEvent.click(screen.getByRole("button", { name: "Set parked" }));
    await waitFor(() =>
      expect(api.patchNode).toHaveBeenCalledWith("n-root", { status: "parked" }),
    );
    expect(api.patchNode).toHaveBeenCalledWith("n-child", { status: "parked" });
    await waitFor(() => expect(api.getMap).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("status")).toHaveTextContent(/2 applied/i);
    await waitFor(() =>
      expect(screen.queryByRole("toolbar", { name: /bulk actions/i })).not.toBeInTheDocument(),
    );
  });

  it("keeps failed ids selected and reports failures after a partial bulk patch", async () => {
    vi.mocked(api.patchNode).mockImplementation((id: string) => {
      if (id === "n-child") return Promise.reject(new Error("disk full"));
      return Promise.resolve(rootRecord);
    });
    renderProject();
    await waitFor(() => expect(screen.getByText("toggle n-root")).toBeInTheDocument());

    fireEvent.click(screen.getByText("toggle n-root"));
    fireEvent.click(screen.getByText("toggle n-child"));
    fireEvent.click(screen.getByRole("button", { name: "Set active" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/1 applied/i);
    expect(alert).toHaveTextContent(/1 failed/i);
    expect(alert).toHaveTextContent(/disk full/i);
    await waitFor(() =>
      expect(screen.getByTestId("graph-canvas")).toHaveAttribute("data-selected-ids", "n-child"),
    );
    expect(api.getMap).toHaveBeenCalledTimes(2);
  });

  it("confirms bulk delete and skips center and parent nodes", async () => {
    vi.mocked(api.deleteNode).mockImplementation((id: string) =>
      id === "n-leaf"
        ? Promise.reject(new Error("locked"))
        : Promise.resolve({ deleted: id }),
    );
    renderProject();
    await waitFor(() => expect(screen.getByText("toggle n-root")).toBeInTheDocument());

    for (const id of ["n-root", "n-child", "n-grand", "n-leaf"]) {
      fireEvent.click(screen.getByText(`toggle ${id}`));
    }
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent(/delete selected nodes/i);
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(api.deleteNode).toHaveBeenCalledWith("n-grand"));
    expect(api.deleteNode).toHaveBeenCalledWith("n-leaf");
    expect(api.deleteNode).not.toHaveBeenCalledWith("n-root");
    expect(api.deleteNode).not.toHaveBeenCalledWith("n-child");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/1 deleted/i);
    expect(alert).toHaveTextContent(/1 failed/i);
    expect(alert).toHaveTextContent(/2 skipped/i);
    expect(alert).toHaveTextContent(/locked/i);
    await waitFor(() => expect(api.getMap).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      const ids = screen.getByTestId("graph-canvas").getAttribute("data-selected-ids") ?? "";
      expect(ids).toContain("n-root");
      expect(ids).toContain("n-child");
      expect(ids).toContain("n-leaf");
      expect(ids).not.toContain("n-grand");
    });
  });

  it("keeps unrelated selected nodes when the primary node is hidden by collapse", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("toggle n-leaf")).toBeInTheDocument());

    fireEvent.click(screen.getByText("toggle n-leaf"));
    fireEvent.click(screen.getByText("toggle n-grand"));
    expect(screen.getByTestId("graph-canvas")).toHaveAttribute(
      "data-selected-ids",
      "n-leaf,n-grand",
    );

    fireEvent.click(screen.getByRole("button", { name: /^outline$/i }));
    const childRow = screen.getByText("Child").closest("li")!;
    fireEvent.click(within(childRow).getByRole("button", { name: "Collapse branch" }));
    expect(screen.queryByText("Grand")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^outline$/i }));
    await waitFor(() =>
      expect(screen.getByTestId("graph-canvas")).toHaveAttribute("data-selected-id", "n-child"),
    );
    const ids = screen.getByTestId("graph-canvas").getAttribute("data-selected-ids") ?? "";
    expect(ids).toContain("n-leaf");
    expect(ids).toContain("n-child");
    expect(ids).not.toContain("n-grand");
  });

  it("requires confirmation before deleting and keeps selection on cancel", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("toggle n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByText("toggle n-root"));
    fireEvent.click(screen.getByText("toggle n-child"));

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(api.deleteNode).not.toHaveBeenCalled();
    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(api.deleteNode).not.toHaveBeenCalled();
    expect(screen.getByTestId("graph-canvas")).toHaveAttribute(
      "data-selected-ids",
      "n-root,n-child",
    );
  });

  it("supports Commit and Clear selection from the bulk bar", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("toggle n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByText("toggle n-root"));
    fireEvent.click(screen.getByText("toggle n-child"));

    fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    await waitFor(() =>
      expect(api.patchNode).toHaveBeenCalledWith("n-root", { status: "committed" }),
    );
    expect(api.patchNode).toHaveBeenCalledWith("n-child", { status: "committed" });
    await waitFor(() =>
      expect(screen.queryByRole("toolbar", { name: /bulk actions/i })).not.toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText("toggle n-root"));
    fireEvent.click(screen.getByText("toggle n-child"));
    const callsBefore = vi.mocked(api.patchNode).mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(screen.queryByRole("toolbar", { name: /bulk actions/i })).not.toBeInTheDocument();
    expect(screen.getByTestId("graph-canvas")).toHaveAttribute("data-selected-ids", "");
    expect(api.patchNode).toHaveBeenCalledTimes(callsBefore);
  });

  it("only skips the center idea root, not other parent-null nodes", async () => {
    const stray: NodeSummary = {
      ...child,
      id: "n-stray",
      type: "concept",
      parent: null,
      title: "Stray",
    };
    vi.mocked(api.getMap).mockResolvedValue(structuredClone({ ...map, nodes: [root, stray] }));
    renderProject();
    await waitFor(() => expect(screen.getByText("toggle n-stray")).toBeInTheDocument());
    fireEvent.click(screen.getByText("toggle n-root"));
    fireEvent.click(screen.getByText("toggle n-stray"));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(api.deleteNode).toHaveBeenCalledWith("n-stray"));
    expect(api.deleteNode).not.toHaveBeenCalledWith("n-root");
  });
});

describe("ProjectMode presentation mode", () => {
  beforeEach(() => {
    vi.mocked(api.getMap).mockReset().mockResolvedValue(structuredClone(map));
    vi.mocked(api.getNode).mockReset().mockResolvedValue(rootRecord);
  });

  function renderProject() {
    return render(
      <ProjectMode
        mapId="map"
        eventTick={0}
        onExit={vi.fn()}
        onOpenMap={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
  }

  it("opens presentation with the selected node and exits with Escape", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByText("select n-root"));
    await waitFor(() => expect(screen.getByTestId("side-panel")).toBeInTheDocument());

    const presentationButton = screen.getByRole("button", { name: /^presentation$/i });
    presentationButton.focus();
    fireEvent.click(presentationButton);
    const exit = screen.getByRole("button", { name: "Exit presentation" });
    expect(exit).toHaveFocus();
    expect(screen.getByText("Root note")).toBeInTheDocument();
    expect(screen.getByTestId("graph-canvas")).toHaveAttribute("data-presentation", "true");
    expect(screen.queryByRole("banner")).not.toBeInTheDocument();
    expect(screen.getByTestId("side-panel")).not.toHaveAttribute("hidden");
    expect(screen.getByTestId("side-panel")).toHaveClass("is-presentation-hidden");
    expect(document.querySelector(".project-mode")).toHaveClass("is-presenting");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Exit presentation" })).not.toBeInTheDocument();
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByTestId("side-panel")).toHaveAttribute("data-node-id", "n-root");
    expect(screen.getByTestId("graph-canvas")).toHaveAttribute("data-selected-id", "n-root");
    expect(screen.getByRole("button", { name: /^presentation$/i })).toHaveFocus();
  });

  it("falls back to the center root when nothing is selected", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /^presentation$/i }));
    expect(screen.getByRole("button", { name: "Exit presentation" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("Root note")).toBeInTheDocument());
    expect(screen.getByRole("heading", { name: "Root" })).toBeInTheDocument();
  });

  it("toggles with p and ignores typing or modifiers", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());

    fireEvent.keyDown(window, { key: "p", ctrlKey: true });
    expect(screen.queryByRole("button", { name: "Exit presentation" })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByLabelText("Hermes prompt"), { key: "p" });
    expect(screen.queryByRole("button", { name: "Exit presentation" })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "p" });
    expect(screen.getByRole("button", { name: "Exit presentation" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "p" });
    expect(screen.queryByRole("button", { name: "Exit presentation" })).not.toBeInTheDocument();
  });

  it("ignores p on select, contentEditable descendants, and while a dialog is open", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());

    fireEvent.keyDown(screen.getByLabelText("Map status"), { key: "p" });
    expect(screen.queryByRole("button", { name: "Exit presentation" })).not.toBeInTheDocument();

    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    const childSpan = document.createElement("span");
    childSpan.textContent = "editable";
    editable.appendChild(childSpan);
    document.body.appendChild(editable);
    fireEvent.keyDown(childSpan, { key: "p" });
    editable.remove();
    expect(screen.queryByRole("button", { name: "Exit presentation" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^synthesize$/i }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "p" });
    expect(screen.queryByRole("button", { name: "Exit presentation" })).not.toBeInTheDocument();
  });

  it("ignores p before map data loads", async () => {
    vi.mocked(api.getMap).mockReturnValue(new Promise<MapRecord>(() => undefined));
    renderProject();
    fireEvent.keyDown(window, { key: "p" });
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Exit presentation" })).not.toBeInTheDocument();
  });

  it("makes the outline inert and hidden while presentation is open", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /^outline$/i }));
    const outline = document.querySelector(".map-outline") as HTMLElement;
    expect(outline).toBeInTheDocument();
    expect(outline).not.toHaveAttribute("inert");

    const presentationButton = screen.getByRole("button", { name: /^presentation$/i });
    presentationButton.focus();
    fireEvent.click(presentationButton);
    expect(screen.getByRole("button", { name: "Exit presentation" })).toHaveFocus();
    expect(outline).toHaveAttribute("inert");
    expect(outline).toHaveAttribute("aria-hidden", "true");
    expect(outline).toHaveClass("is-presentation-hidden");
    expect(
      screen.queryByRole("navigation", { name: /map outline/i }),
    ).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(outline).not.toHaveAttribute("inert");
    expect(outline).not.toHaveAttribute("aria-hidden");
    expect(screen.getByRole("navigation", { name: /map outline/i })).toBeInTheDocument();
    expect(presentationButton).toHaveFocus();
  });

  it("keeps the editor inert behind presentation and focuses the exit control", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    fireEvent.click(screen.getByText("select n-root"));
    await waitFor(() => expect(screen.getByRole("button", { name: /edit note/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /edit note/i }));
    await waitFor(() => expect(screen.getByTestId("note-editor")).toBeInTheDocument());

    const presentationButton = screen.getByRole("button", { name: /^presentation$/i });
    presentationButton.focus();
    fireEvent.click(presentationButton);
    expect(screen.getByRole("button", { name: "Exit presentation" })).toHaveFocus();
    const editor = screen.getByTestId("note-editor");
    expect(editor).toHaveAttribute("data-presentation", "true");
    expect(editor).toHaveAttribute("aria-hidden", "true");
    expect(editor).toHaveClass("is-presentation-hidden");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(editor).toHaveAttribute("data-presentation", "false");
    expect(editor).not.toHaveAttribute("aria-hidden");
    expect(presentationButton).toHaveFocus();
  });

  it("captures focus before background chrome becomes inert and restores it", async () => {
    renderProject();
    await waitFor(() => expect(screen.getByText("select n-root")).toBeInTheDocument());
    const selectButton = screen.getByText("select n-root");
    selectButton.focus();

    fireEvent.keyDown(window, { key: "p" });
    expect(screen.getByRole("button", { name: "Exit presentation" })).toHaveFocus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(selectButton).toHaveFocus();
  });
});
