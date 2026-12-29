import { buildThinkingPrompt, movesFor, THINKING_MOVES } from "./thinkingMoves";
import { expect, it } from "vitest";

it("offers every roadmap thinking move with labels and prompts", () => {
  const labels = THINKING_MOVES.map((move) => move.label);
  expect(labels).toEqual(expect.arrayContaining([
    "Expand", "Challenge", "Find missing questions", "Split", "Steelman",
    "Find analogies", "What would change my mind", "Find evidence",
    "Spar", "Find gaps", "Cluster themes", "Propose structure", "Interview me",
  ]));
  expect(movesFor("node", "question").some((move) => move.id === "challenge")).toBe(true);
  expect(movesFor("map").every((move) => move.scope === "map")).toBe(true);
});

it("builds a draft-only prompt with node context", () => {
  const prompt = buildThinkingPrompt("expand", {
    mapTitle: "Battery idea", nodeId: "n-abc123", nodeTitle: "Thin anode", nodeType: "concept",
  });
  expect(prompt).toContain("Thin anode");
  expect(prompt).toContain("n-abc123");
  expect(prompt).toContain("draft=true");
  expect(prompt).toContain("Do not edit existing nodes");
});

it("provides an interview map move with its own approval-gated prompt", () => {
  const interview = movesFor("map").find((move) => move.id === "interview");
  expect(interview?.label).toBe("Interview me");
  const prompt = buildThinkingPrompt("interview", { mapTitle: "Battery idea" });
  expect(prompt).toContain("Battery idea");
  expect(prompt).toContain("one question at a time");
  expect(prompt).toContain("Creater MCP tools");
  expect(prompt).toContain("add_node(..., draft=True)");
  expect(prompt).toContain("draft=true");
  expect(prompt).toMatch(/stop for approval before any tool that changes existing nodes/i);
});

it("includes required instructions and available context in every prompt", () => {
  const ids = new Set(THINKING_MOVES.map((move) => move.id));
  expect(ids.size).toBe(13);
  for (const move of THINKING_MOVES.filter((item) => item.id !== "interview")) {
    expect(move.prompt).toBeTypeOf("function");
    const prompt = buildThinkingPrompt(move.id, {
      mapTitle: "Battery idea",
      nodeId: "n-abc123",
      nodeTitle: "Thin anode",
      nodeType: "concept",
    });
    expect(prompt).toContain("Battery idea");
    expect(prompt).toContain("n-abc123");
    expect(prompt).toContain("Thin anode");
    expect(prompt).toContain("concept");
    expect(prompt).toContain("Creater MCP tools");
    expect(prompt).toContain("add_node(..., draft=True)");
    expect(prompt).toContain("draft=true");
    expect(prompt).toContain("Do not edit existing nodes; leave review to me.");
  }
});

it("omits absent node context and rejects unknown move ids", () => {
  const prompt = buildThinkingPrompt("gaps", { mapTitle: "Battery idea" });
  expect(prompt).toContain("Battery idea");
  expect(prompt).not.toContain("undefined");
  expect(() => buildThinkingPrompt("nope" as never, { mapTitle: "Battery idea" })).toThrow(
    "Unknown thinking move",
  );
});
