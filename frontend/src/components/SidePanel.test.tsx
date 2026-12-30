import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SidePanel } from "./SidePanel";
import { api } from "../api";
import type { MapRecord, NodeRecord } from "../types";

vi.mock("../api", () => ({
  api: {
    patchNode: vi.fn(),
    addNode: vi.fn(),
    deleteNode: vi.fn(),
    unlinkNodes: vi.fn(),
    answerQuestion: vi.fn(),
    relatedNodes: vi.fn(),
  },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

const node: NodeRecord = {
  id: "n-abc123",
  map: "map",
  type: "concept",
  status: "active",
  title: "Streak counter",
  snippet: "Daily streak",
  parent: "n-root",
  edges: [],
  draft: false,
  pos: null,
  tags: [],
  color: "neutral",
  icon: "default",
  body: "Daily streak",
  created: "2026-12-29T00:00:00Z",
  updated: "2026-12-29T00:00:00Z",
};

const map: MapRecord = {
  id: "map",
  title: "Idea",
  status: "shaping",
  created: "2026-12-29T00:00:00Z",
  updated: "2026-12-29T00:00:00Z",
  tags: [],
  outcome: "",
  seed: "seed",
  nodes: [
    {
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
    },
    {
      id: node.id,
      map: "map",
      type: node.type,
      status: node.status,
      title: node.title,
      snippet: node.snippet,
      parent: node.parent,
      edges: [],
      draft: false,
      pos: null,
      tags: [],
      color: "neutral",
      icon: "default",
    },
  ],
};

function renderPanel(overrides: Partial<NodeRecord> = {}) {
  const handlers = {
    onClose: vi.fn(),
    onSelectNode: vi.fn(),
    onEditNote: vi.fn(),
    onStartLink: vi.fn(),
    onChanged: vi.fn(),
    onError: vi.fn(),
    onThinkingMove: vi.fn(),
    onOpenRelated: vi.fn(),
  };
  const current = { ...node, ...overrides };
  render(
    <SidePanel
      map={{ ...map, nodes: map.nodes.map((n) => (n.id === current.id ? { ...n, ...overrides } : n)) }}
      nodeId={current.id}
      node={current}
      {...handlers}
    />,
  );
  return handlers;
}

describe("SidePanel actions", () => {
  beforeEach(() => {
    vi.mocked(api.patchNode).mockReset().mockResolvedValue(node);
    vi.mocked(api.deleteNode).mockReset().mockResolvedValue({ deleted: node.id });
    vi.mocked(api.answerQuestion).mockReset().mockResolvedValue({ ...node, status: "answered" });
    vi.mocked(api.relatedNodes).mockReset().mockResolvedValue([]);
  });

  it("uses buttons instead of selects and calls actions directly", async () => {
    const handlers = renderPanel();
    expect(screen.queryByRole("combobox", { name: /type/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^question$/i }));
    await waitFor(() =>
      expect(api.patchNode).toHaveBeenCalledWith("n-abc123", { type: "question", draft: false }),
    );

    fireEvent.click(screen.getByRole("button", { name: /^park$/i }));
    await waitFor(() =>
      expect(api.patchNode).toHaveBeenCalledWith("n-abc123", { status: "parked", draft: false }),
    );

    fireEvent.click(screen.getByRole("button", { name: /edit note/i }));
    expect(handlers.onEditNote).toHaveBeenCalledWith("n-abc123");

    fireEvent.click(screen.getByRole("button", { name: /^link$/i }));
    expect(handlers.onStartLink).toHaveBeenCalledWith("n-abc123");
  });

  it("opens the answer form for a question and submits the answer", async () => {
    renderPanel({ type: "question" });
    fireEvent.click(screen.getByRole("button", { name: /^answer$/i }));
    fireEvent.change(screen.getByLabelText("Answer"), { target: { value: "Tap once a day." } });
    fireEvent.click(screen.getByRole("button", { name: /answer question/i }));
    await waitFor(() =>
      expect(api.answerQuestion).toHaveBeenCalledWith("n-abc123", "Tap once a day."),
    );
  });

  it("renders node thinking moves and reports the chosen move", () => {
    const handlers = renderPanel({ type: "question" });
    fireEvent.click(screen.getByRole("button", { name: /^expand$/i }));
    expect(handlers.onThinkingMove).toHaveBeenCalledWith("expand");
  });

  it("accepts and discards a draft node", async () => {
    const handlers = renderPanel({ draft: true });
    fireEvent.click(screen.getByRole("button", { name: /accept draft/i }));
    await waitFor(() =>
      expect(api.patchNode).toHaveBeenCalledWith("n-abc123", { draft: false }),
    );
    await waitFor(() => expect(handlers.onChanged).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: /discard draft/i }));
    await waitFor(() => expect(api.deleteNode).toHaveBeenCalledWith("n-abc123"));
    await waitFor(() => expect(handlers.onChanged).toHaveBeenCalledTimes(2));
  });

  it("shows node tags and saves edited comma-separated tags", async () => {
    const handlers = renderPanel({ tags: ["work"] });
    expect(screen.getByText("work")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /edit tags/i }));
    const input = screen.getByLabelText("Tags");
    expect(input).toHaveValue("work");
    fireEvent.change(input, { target: { value: "work, urgent" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() =>
      expect(api.patchNode).toHaveBeenCalledWith("n-abc123", { tags: ["work", "urgent"] }),
    );
    await waitFor(() => expect(handlers.onChanged).toHaveBeenCalledTimes(1));
  });

  it("clears node tags when the tag input is emptied", async () => {
    renderPanel({ tags: ["work"] });
    fireEvent.click(screen.getByRole("button", { name: /edit tags/i }));
    fireEvent.change(screen.getByLabelText("Tags"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() =>
      expect(api.patchNode).toHaveBeenCalledWith("n-abc123", { tags: [] }),
    );
  });

  it("updates node color and icon through appearance selects", async () => {
    const handlers = renderPanel();
    const color = screen.getByLabelText("Color");
    expect(color).toHaveValue("neutral");
    fireEvent.change(color, { target: { value: "purple" } });
    await waitFor(() =>
      expect(api.patchNode).toHaveBeenCalledWith("n-abc123", { color: "purple" }),
    );
    await waitFor(() => expect(handlers.onChanged).toHaveBeenCalledTimes(1));

    const icon = screen.getByLabelText("Icon");
    expect(icon).toHaveValue("default");
    fireEvent.change(icon, { target: { value: "star" } });
    await waitFor(() =>
      expect(api.patchNode).toHaveBeenLastCalledWith("n-abc123", { icon: "star" }),
    );
    await waitFor(() => expect(handlers.onChanged).toHaveBeenCalledTimes(2));
  });

  it("loads related ideas and opens the chosen cross-map node", async () => {
    vi.mocked(api.relatedNodes).mockResolvedValueOnce([
      {
        id: "n-rel001",
        map_id: "other-map",
        map_title: "Materials Lab",
        title: "Battery storage materials",
        snippet: "New chemistry",
        score: 6,
      },
    ]);
    const handlers = renderPanel();
    expect(await screen.findByText("Related ideas")).toBeInTheDocument();
    await waitFor(() => expect(api.relatedNodes).toHaveBeenCalledWith("n-abc123"));
    expect(screen.getByText("Battery storage materials")).toBeInTheDocument();
    expect(screen.getByText("Materials Lab")).toBeInTheDocument();
    expect(screen.getByText("6")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Battery storage materials.*Materials Lab.*6/i }),
    );
    expect(handlers.onOpenRelated).toHaveBeenCalledWith("other-map", "n-rel001");
  });

  it("hides related ideas when none are returned", async () => {
    renderPanel();
    await waitFor(() => expect(api.relatedNodes).toHaveBeenCalledWith("n-abc123"));
    expect(screen.queryByText("Related ideas")).not.toBeInTheDocument();
  });

  it("reports draft review errors", async () => {
    vi.mocked(api.patchNode).mockRejectedValueOnce(new Error("disk full"));
    const handlers = renderPanel({ draft: true });
    fireEvent.click(screen.getByRole("button", { name: /accept draft/i }));
    await waitFor(() =>
      expect(handlers.onError).toHaveBeenCalledWith(expect.stringContaining("disk full")),
    );
    expect(screen.getByRole("alert")).toHaveTextContent("disk full");
  });

  it("hides non-destructively in presentation and keeps panel scroll intact", () => {
    vi.mocked(api.relatedNodes).mockResolvedValue([]);
    const props = {
      map,
      nodeId: node.id,
      node,
      onClose: vi.fn(),
      onSelectNode: vi.fn(),
      onEditNote: vi.fn(),
      onStartLink: vi.fn(),
      onChanged: vi.fn(),
      onError: vi.fn(),
      onThinkingMove: vi.fn(),
      onOpenRelated: vi.fn(),
    };
    const { container, rerender } = render(<SidePanel {...props} />);
    const scroll = container.querySelector(".panel-scroll") as HTMLElement;
    scroll.scrollTop = 180;

    rerender(<SidePanel {...props} presentation />);
    const panel = container.querySelector(".side-panel") as HTMLElement;
    expect(panel).not.toHaveAttribute("hidden");
    expect(panel).toHaveClass("is-presentation-hidden");
    expect(panel).toHaveAttribute("inert");
    expect(panel).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector(".panel-scroll")).toBe(scroll);
    expect(scroll.scrollTop).toBe(180);

    rerender(<SidePanel {...props} />);
    expect(panel).not.toHaveClass("is-presentation-hidden");
    expect(panel).not.toHaveAttribute("inert");
    expect(container.querySelector(".panel-scroll")).toBe(scroll);
    expect(scroll.scrollTop).toBe(180);
  });
});
