import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import type { OpenQuestion } from "../types";
import { QuestionsPage } from "./QuestionsPage";

vi.mock("../api", () => ({
  api: {
    listQuestions: vi.fn(),
  },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

const questions: OpenQuestion[] = [
  {
    id: "q-alpha",
    map_id: "map-alpha",
    map_title: "Alpha Map",
    title: "Which direction should we take?",
    snippet: "A long snippet that should wrap onto more than one line when the card is narrow.",
    created: "2026-12-29T00:00:00Z",
  },
  {
    id: "q-beta",
    map_id: "map-beta",
    map_title: "Beta Map",
    title: "Is this still true?",
    snippet: "",
    created: "2026-12-29T00:00:00Z",
  },
];

function renderQuestions() {
  const onBack = vi.fn();
  const onOpenQuestion = vi.fn();
  render(<QuestionsPage onBack={onBack} onOpenQuestion={onOpenQuestion} />);
  return { onBack, onOpenQuestion };
}

describe("QuestionsPage", () => {
  beforeEach(() => {
    vi.mocked(api.listQuestions).mockReset().mockResolvedValue(questions);
  });

  it("lists open questions and opens the matching map node", async () => {
    const { onOpenQuestion } = renderQuestions();

    expect(await screen.findByRole("heading", { name: "Open questions" })).toBeInTheDocument();
    expect(await screen.findByText("Which direction should we take?")).toBeInTheDocument();
    expect(screen.getByText("Alpha Map")).toBeInTheDocument();
    expect(screen.getByText("Beta Map")).toBeInTheDocument();
    expect(screen.getByText(/2 open questions/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /which direction should we take/i }));
    expect(onOpenQuestion).toHaveBeenCalledWith("map-alpha", "q-alpha");
  });

  it("shows an empty state when there are no open questions", async () => {
    vi.mocked(api.listQuestions).mockResolvedValueOnce([]);
    renderQuestions();

    expect(await screen.findByText("No open questions.")).toBeInTheDocument();
  });

  it("reloads the list when refresh is clicked", async () => {
    vi.mocked(api.listQuestions).mockResolvedValueOnce([]);
    renderQuestions();
    await screen.findByText("No open questions.");

    vi.mocked(api.listQuestions).mockResolvedValueOnce(questions);
    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));

    expect(await screen.findByText("Which direction should we take?")).toBeInTheDocument();
    expect(api.listQuestions).toHaveBeenCalledTimes(2);
  });

  it("shows errors, goes back, and recovers with refresh", async () => {
    vi.mocked(api.listQuestions).mockRejectedValueOnce(new Error("Questions unavailable."));
    const { onBack } = renderQuestions();

    expect(await screen.findByRole("alert")).toHaveTextContent("Questions unavailable.");
    fireEvent.click(screen.getByRole("button", { name: /back/i }));
    expect(onBack).toHaveBeenCalled();

    vi.mocked(api.listQuestions).mockResolvedValueOnce(questions);
    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));
    await waitFor(() => expect(screen.getByText("Alpha Map")).toBeInTheDocument());
  });
});
