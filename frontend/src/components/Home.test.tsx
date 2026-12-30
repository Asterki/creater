import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Home } from "./Home";
import { api } from "../api";
import { MAP_TEMPLATES } from "../lib/templates";
import type { MapRecord, MapSummary, OpenQuestion, RediscoveryResult } from "../types";

vi.mock("../api", () => ({
  api: {
    listMaps: vi.fn(),
    createMap: vi.fn(),
    listQuestions: vi.fn(),
    rediscovery: vi.fn(),
  },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

const created: MapRecord = {
  id: "saved-map",
  title: "Saved",
  status: "shaping",
  created: "2026-12-29T00:00:00Z",
  updated: "2026-12-29T00:00:00Z",
  tags: [],
  outcome: "",
  seed: "",
  nodes: [],
};

const shapingMap: MapSummary = {
  id: "shaping-map",
  title: "Active idea",
  status: "shaping",
  created: "2026-12-29T00:00:00Z",
  updated: "2026-12-29T00:00:00Z",
  tags: [],
  outcome: "",
  node_count: 2,
};

const parkedMap: MapSummary = {
  id: "parked-map",
  title: "Parked idea",
  status: "parked",
  created: "2026-12-28T00:00:00Z",
  updated: "2026-12-28T00:00:00Z",
  tags: [],
  outcome: "",
  node_count: 1,
};

const openQuestion: OpenQuestion = {
  id: "q-open",
  map_id: "shaping-map",
  map_title: "Active idea",
  title: "Which battery chemistry?",
  snippet: "Safety versus range.",
  created: "2026-12-27T00:00:00Z",
};

function resetApi() {
  vi.mocked(api.listMaps).mockReset().mockResolvedValue([]);
  vi.mocked(api.createMap).mockReset().mockResolvedValue(created);
  vi.mocked(api.listQuestions).mockReset().mockResolvedValue([]);
  vi.mocked(api.rediscovery).mockReset().mockResolvedValue({ pair: null, revisit: [] });
}

function renderHome() {
  const onOpenMap = vi.fn();
  const onOpenSettings = vi.fn();
  const onOpenQuestions = vi.fn();
  const onOpenSearch = vi.fn();
  const onOpenCapture = vi.fn();
  render(
    <Home
      eventTick={0}
      onOpenMap={onOpenMap}
      onOpenSettings={onOpenSettings}
      onOpenQuestions={onOpenQuestions}
      onOpenSearch={onOpenSearch}
      onOpenCapture={onOpenCapture}
      theme="dark"
      onToggleTheme={vi.fn()}
    />,
  );
  return { onOpenMap, onOpenSettings, onOpenQuestions, onOpenSearch, onOpenCapture };
}

describe("Home map creation", () => {
  beforeEach(() => {
    resetApi();
  });

  it("opens map setup options from a chevron-only toggle", async () => {
    renderHome();
    await waitFor(() => expect(api.listMaps).toHaveBeenCalled());

    expect(
      screen.getByRole("heading", { name: "What are we creating today?" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Working title")).not.toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Map options" });
    expect(toggle).toHaveTextContent("");
    fireEvent.click(toggle);
    expect(screen.getByLabelText("Working title")).toBeInTheDocument();
    expect(screen.getByLabelText("Status")).toBeInTheDocument();
    expect(screen.getByLabelText("Tags")).toBeInTheDocument();
  });

  it("adds ambient glows behind the creative workspace", async () => {
    renderHome();
    await waitFor(() => expect(api.listMaps).toHaveBeenCalled());

    const ambient = document.querySelector(".home-ambient");
    expect(ambient).not.toBeNull();
    expect(ambient).toHaveAttribute("aria-hidden", "true");
    expect(ambient?.querySelectorAll(".ambient-glow").length).toBeGreaterThanOrEqual(3);
  });

  it("starts from a seed prompt that fills the idea field", async () => {
    renderHome();
    await waitFor(() => expect(api.listMaps).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "A question I can't shake" }));
    expect(screen.getByLabelText("Idea")).toHaveValue("A question I can't shake");
  });

  it("shows a decorative map constellation behind the hero", async () => {
    renderHome();
    await waitFor(() => expect(api.listMaps).toHaveBeenCalled());

    const constellation = document.querySelector(".hero-constellation");
    expect(constellation).not.toBeNull();
    expect(constellation).toHaveAttribute("aria-hidden", "true");
  });

  it("accepts a title alone, a seed alone, and rejects both empty", async () => {
    const { onOpenMap } = renderHome();
    await waitFor(() => expect(api.listMaps).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: /create map/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Add a title or an idea to start.",
    );

    fireEvent.click(screen.getByRole("button", { name: "Map options" }));
    fireEvent.change(screen.getByLabelText("Working title"), {
      target: { value: "Quick idea" },
    });
    fireEvent.click(screen.getByRole("button", { name: /create map/i }));
    await waitFor(() =>
      expect(api.createMap).toHaveBeenCalledWith("Quick idea", "", {
        status: "shaping",
        tags: [],
      }),
    );
    expect(onOpenMap).toHaveBeenCalledWith("saved-map");

    vi.mocked(api.createMap).mockClear();
    fireEvent.change(screen.getByLabelText("Idea"), {
      target: { value: "A rough thought." },
    });
    fireEvent.click(screen.getByRole("button", { name: /create map/i }));
    await waitFor(() =>
      expect(api.createMap).toHaveBeenCalledWith("A rough thought", "A rough thought.", {
        status: "shaping",
        tags: [],
      }),
    );
  });

  it("creates a map with status and tags chosen in the options panel", async () => {
    const { onOpenMap } = renderHome();
    await waitFor(() => expect(api.listMaps).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText("Idea"), {
      target: { value: "A studio habit." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Map options" }));
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "parked" } });
    fireEvent.change(screen.getByLabelText("Tags"), { target: { value: "work, urgent" } });
    fireEvent.click(screen.getByRole("button", { name: /create map/i }));

    await waitFor(() =>
      expect(api.createMap).toHaveBeenCalledWith("A studio habit", "A studio habit.", {
        status: "parked",
        tags: ["work", "urgent"],
      }),
    );
    expect(onOpenMap).toHaveBeenCalledWith("saved-map");
  });

  it("fills composer fields from an explicitly chosen template", async () => {
    renderHome();
    await waitFor(() => expect(api.listMaps).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "Map options" }));
    const select = screen.getByLabelText("Template") as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual([
      "None",
      "Decision",
      "Research question",
      "Project brief",
    ]);
    expect(select).toHaveValue("");

    const research = MAP_TEMPLATES.find((template) => template.id === "research")!;
    fireEvent.change(select, { target: { value: "research" } });
    expect(screen.getByLabelText("Idea")).toHaveValue(research.seed);
    expect(screen.getByLabelText("Working title")).toHaveValue(research.title);
    expect(screen.getByLabelText("Tags")).toHaveValue(research.tags.join(", "));
    expect(screen.getByLabelText("Status")).toHaveValue(research.status);
  });

  it("keeps typed values until a template is explicitly chosen again", async () => {
    renderHome();
    await waitFor(() => expect(api.listMaps).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText("Idea"), { target: { value: "My own idea." } });
    fireEvent.click(screen.getByRole("button", { name: "Map options" }));
    fireEvent.change(screen.getByLabelText("Working title"), {
      target: { value: "My title" },
    });
    fireEvent.change(screen.getByLabelText("Tags"), { target: { value: "mine" } });
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "parked" } });
    const select = screen.getByLabelText("Template");
    expect(screen.getByLabelText("Idea")).toHaveValue("My own idea.");

    const decision = MAP_TEMPLATES.find((template) => template.id === "decision")!;
    fireEvent.change(select, { target: { value: "decision" } });
    expect(screen.getByLabelText("Idea")).toHaveValue(decision.seed);
    expect(screen.getByLabelText("Working title")).toHaveValue(decision.title);
    expect(screen.getByLabelText("Tags")).toHaveValue(decision.tags.join(", "));
    expect(screen.getByLabelText("Status")).toHaveValue(decision.status);

    fireEvent.change(screen.getByLabelText("Idea"), { target: { value: "Edited after template." } });
    fireEvent.change(select, { target: { value: "" } });
    expect(screen.getByLabelText("Idea")).toHaveValue("Edited after template.");
    expect(screen.getByLabelText("Working title")).toHaveValue(decision.title);
  });

  it("creates a map with the chosen template fields", async () => {
    renderHome();
    await waitFor(() => expect(api.listMaps).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "Map options" }));
    fireEvent.change(screen.getByLabelText("Template"), { target: { value: "project" } });
    const project = MAP_TEMPLATES.find((template) => template.id === "project")!;
    fireEvent.click(screen.getByRole("button", { name: /create map/i }));

    await waitFor(() =>
      expect(api.createMap).toHaveBeenCalledWith(project.title, project.seed, {
        status: project.status,
        tags: project.tags,
      }),
    );
  });
});

describe("Home settings", () => {
  beforeEach(() => {
    resetApi();
  });

  it("opens settings from the landing header", async () => {
    const { onOpenSettings } = renderHome();
    await waitFor(() => expect(api.listMaps).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /settings/i }));
    expect(onOpenSettings).toHaveBeenCalled();
  });
});

describe("Home questions", () => {
  beforeEach(() => {
    resetApi();
  });

  it("opens the global questions page from the landing header", async () => {
    const { onOpenQuestions } = renderHome();
    await waitFor(() => expect(api.listMaps).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /questions/i }));
    expect(onOpenQuestions).toHaveBeenCalled();
  });
});

describe("Home search", () => {
  beforeEach(() => {
    resetApi();
  });

  it("opens the global search page from the landing header", async () => {
    const { onOpenSearch } = renderHome();
    await waitFor(() => expect(api.listMaps).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /search/i }));
    expect(onOpenSearch).toHaveBeenCalled();
  });
});

describe("Home capture", () => {
  beforeEach(() => {
    resetApi();
  });

  it("opens quick capture from the landing header", async () => {
    const { onOpenCapture } = renderHome();
    await waitFor(() => expect(api.listMaps).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /capture/i }));
    expect(onOpenCapture).toHaveBeenCalled();
  });
});

describe("Home revisit", () => {
  beforeEach(() => {
    resetApi();
  });

  it("shows parked maps and open questions without duplicating parked maps in Maps", async () => {
    vi.mocked(api.listMaps).mockResolvedValue([shapingMap, parkedMap]);
    vi.mocked(api.listQuestions).mockResolvedValue([openQuestion]);
    const { onOpenMap } = renderHome();

    expect(await screen.findByRole("heading", { name: "Revisit" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Which battery chemistry\?/ })).toBeInTheDocument();
    expect(screen.getAllByText("Parked idea")).toHaveLength(1);
    const mapsSection = screen.getByRole("region", { name: "Maps" });
    expect(within(mapsSection).getByText("Active idea")).toBeInTheDocument();
    expect(within(mapsSection).queryByText("Parked idea")).not.toBeInTheDocument();
    const revisitSection = screen.getByRole("region", { name: "Revisit" });
    expect(within(revisitSection).getByText("Parked idea")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Parked idea/ }));
    expect(onOpenMap).toHaveBeenCalledWith("parked-map");
    fireEvent.click(screen.getByRole("button", { name: /Which battery chemistry\?/ }));
    expect(onOpenMap).toHaveBeenCalledWith("shaping-map", "q-open");
  });

  it("caps revisited questions at the three oldest unique ids", async () => {
    const questions = [1, 2, 3, 4].map((index) => ({
      ...openQuestion,
      id: `q-${index}`,
      title: `Question ${index}`,
    }));
    vi.mocked(api.listQuestions).mockResolvedValue([
      questions[0],
      questions[1],
      questions[0],
      questions[2],
      questions[3],
    ]);
    renderHome();

    expect(await screen.findByText("Question 3")).toBeInTheDocument();
    expect(screen.getByText("Question 1")).toBeInTheDocument();
    expect(screen.queryByText("Question 4")).not.toBeInTheDocument();
    expect(screen.getAllByText("Question 1")).toHaveLength(1);
  });

  it("shows the maps error and no empty state when only maps fail", async () => {
    vi.mocked(api.listMaps).mockRejectedValue(new Error("maps down"));
    renderHome();

    expect(await screen.findByRole("alert")).toHaveTextContent("maps down");
    expect(screen.queryByText("No maps yet.")).not.toBeInTheDocument();
  });

  it("hides Revisit when there are no parked maps or open questions", async () => {
    vi.mocked(api.listMaps).mockResolvedValue([shapingMap]);
    renderHome();

    expect(await screen.findByText("Active idea")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Revisit" })).not.toBeInTheDocument();
  });

  it("opens the global questions page from Revisit", async () => {
    vi.mocked(api.listQuestions).mockResolvedValue([openQuestion]);
    const { onOpenQuestions } = renderHome();
    await screen.findByRole("heading", { name: "Revisit" });
    fireEvent.click(screen.getByRole("button", { name: "Open questions" }));
    expect(onOpenQuestions).toHaveBeenCalled();
  });
});


describe("Home rediscover", () => {
  const rediscovery: RediscoveryResult = {
    pair: {
      left: {
        id: "n-left",
        map_id: "left-map",
        map_title: "Left map",
        title: "Left idea",
        snippet: "Left snippet",
      },
      right: {
        id: "n-right",
        map_id: "right-map",
        map_title: "Right map",
        title: "Right idea",
        snippet: "Right snippet",
      },
    },
    revisit: [
      {
        kind: "question",
        id: "q-open",
        map_id: "shaping-map",
        title: "Which battery chemistry?",
        meta: "Active idea",
      },
      {
        kind: "map",
        id: "parked-map",
        map_id: "parked-map",
        title: "Parked idea",
        meta: "2026-12-28T00:00:00Z",
      },
    ],
  };

  beforeEach(() => {
    resetApi();
    vi.mocked(api.rediscovery).mockResolvedValue(rediscovery);
  });

  it("renders pair and revisit rows and opens the selected map or node", async () => {
    const { onOpenMap } = renderHome();

    expect(await screen.findByRole("heading", { name: "Rediscover" })).toBeInTheDocument();
    const section = screen.getByRole("region", { name: "Rediscover" });
    expect(within(section).getByText("Left idea")).toBeInTheDocument();
    expect(within(section).getByText("Left map")).toBeInTheDocument();
    expect(within(section).getByText("Right idea")).toBeInTheDocument();
    expect(within(section).getByText("Right map")).toBeInTheDocument();

    fireEvent.click(within(section).getByRole("button", { name: "Open left" }));
    expect(onOpenMap).toHaveBeenCalledWith("left-map", "n-left");
    fireEvent.click(within(section).getByRole("button", { name: "Open right" }));
    expect(onOpenMap).toHaveBeenCalledWith("right-map", "n-right");

    fireEvent.click(within(section).getByRole("button", { name: /Which battery chemistry\?/ }));
    expect(onOpenMap).toHaveBeenCalledWith("shaping-map", "q-open");
    fireEvent.click(within(section).getByRole("button", { name: /Parked idea/ }));
    expect(onOpenMap).toHaveBeenCalledWith("parked-map");
  });

  it("re-fetches on Shuffle and hides while loading or empty", async () => {
    let resolveSecond: (value: RediscoveryResult) => void = () => {};
    vi.mocked(api.rediscovery)
      .mockResolvedValueOnce(rediscovery)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }),
      );
    renderHome();

    await screen.findByRole("heading", { name: "Rediscover" });
    const shuffle = screen.getByRole("button", { name: "Shuffle" });
    fireEvent.click(shuffle);
    await waitFor(() => expect(api.rediscovery).toHaveBeenCalledTimes(2));
    expect(shuffle).toBeDisabled();

    resolveSecond({ pair: null, revisit: [] });
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "Rediscover" })).not.toBeInTheDocument(),
    );
  });

  it("hides Rediscover when there is no pair or revisit data", async () => {
    vi.mocked(api.rediscovery).mockResolvedValue({ pair: null, revisit: [] });
    vi.mocked(api.listMaps).mockResolvedValue([shapingMap]);
    renderHome();

    expect(await screen.findByText("Active idea")).toBeInTheDocument();
    await waitFor(() => expect(api.rediscovery).toHaveBeenCalled());
    expect(screen.queryByRole("heading", { name: "Rediscover" })).not.toBeInTheDocument();
  });

  it("hides Rediscover when loading fails", async () => {
    vi.mocked(api.rediscovery).mockRejectedValue(new Error("down"));
    renderHome();

    expect(await screen.findByRole("heading", { name: "Maps" })).toBeInTheDocument();
    await waitFor(() => expect(api.rediscovery).toHaveBeenCalled());
    expect(screen.queryByRole("heading", { name: "Rediscover" })).not.toBeInTheDocument();
  });
});
