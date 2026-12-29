import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoteEditorPage } from "./NoteEditorPage";
import { api } from "../api";
import type { NodeRecord } from "../types";

vi.mock("../api", () => ({
  api: { patchNode: vi.fn() },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

vi.mock("./MarkdownEditor", () => ({
  MarkdownEditor: ({
    value,
    onChange,
    ariaLabel,
  }: {
    value: string;
    onChange: (value: string) => void;
    ariaLabel?: string;
  }) => (
    <textarea
      aria-label={ariaLabel}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

const node: NodeRecord = {
  id: "n-abc123",
  map: "map",
  type: "concept",
  status: "active",
  title: "Streak counter",
  snippet: "Old note",
  parent: null,
  edges: [],
  draft: false,
  pos: null,
  tags: [],
  body: "Old note",
  created: "2026-12-29T00:00:00Z",
  updated: "2026-12-29T00:00:00Z",
};

describe("NoteEditorPage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(api.patchNode).mockReset();
    vi.mocked(api.patchNode).mockResolvedValue({ ...node, body: "saved" });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("autosaves the note after a typing pause and flushes before closing", async () => {
    const onClose = vi.fn();
    const onError = vi.fn();
    render(
      <NoteEditorPage node={node} onClose={onClose} onChanged={vi.fn()} onError={onError} />,
    );

    const title = screen.getByLabelText("Title");
    expect(title).not.toHaveFocus();

    fireEvent.change(screen.getByLabelText(/note/i), { target: { value: "New note" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(api.patchNode).toHaveBeenCalledWith("n-abc123", {
      title: "Streak counter",
      body: "New note",
      draft: false,
    });

    fireEvent.change(screen.getByLabelText(/note/i), { target: { value: "Latest note" } });
    fireEvent.click(screen.getByRole("button", { name: /back to map/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.patchNode).toHaveBeenLastCalledWith("n-abc123", {
      title: "Streak counter",
      body: "Latest note",
      draft: false,
    });
    expect(onClose).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });

  it("keeps the editor open and the draft intact when saving fails", async () => {
    const onClose = vi.fn();
    const onError = vi.fn();
    vi.mocked(api.patchNode).mockRejectedValue(new Error("disk full"));
    render(
      <NoteEditorPage node={node} onClose={onClose} onChanged={vi.fn()} onError={onError} />,
    );

    fireEvent.change(screen.getByLabelText(/note/i), { target: { value: "Keep me" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(onError).toHaveBeenCalledWith("disk full");
    expect(screen.getByRole("alert")).toHaveTextContent("disk full");
    expect(screen.getByLabelText(/note/i)).toHaveValue("Keep me");

    const callsBeforeBack = vi.mocked(api.patchNode).mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: /back to map/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(vi.mocked(api.patchNode).mock.calls.length).toBeGreaterThan(callsBeforeBack);
    expect(onError).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("registers a flush function that saves the latest draft", async () => {
    const registerFlush = vi.fn();
    render(
      <NoteEditorPage
        node={node}
        onClose={vi.fn()}
        onChanged={vi.fn()}
        onError={vi.fn()}
        registerFlush={registerFlush}
      />,
    );
    const flush = registerFlush.mock.calls[0][0] as () => Promise<boolean>;
    fireEvent.change(screen.getByLabelText(/note/i), { target: { value: "Flushed note" } });
    let result = false;
    await act(async () => {
      result = await flush();
    });
    expect(result).toBe(true);
    expect(api.patchNode).toHaveBeenCalledWith("n-abc123", {
      title: "Streak counter",
      body: "Flushed note",
      draft: false,
    });
  });
});
