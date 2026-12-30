import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoteEditorPage } from "./NoteEditorPage";
import { api } from "../api";
import type { NodeRecord } from "../types";

vi.mock("../api", () => ({
  api: { patchNode: vi.fn(), uploadAttachment: vi.fn(), captureLink: vi.fn() },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

vi.mock("./MarkdownEditor", () => ({
  MarkdownEditor: ({
    value,
    onChange,
    onSelectionChange,
    ariaLabel,
  }: {
    value: string;
    onChange: (value: string) => void;
    onSelectionChange?: (start: number, end: number) => void;
    ariaLabel?: string;
  }) => (
    <textarea
      aria-label={ariaLabel}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onSelect={(event) =>
        onSelectionChange?.(event.currentTarget.selectionStart, event.currentTarget.selectionEnd)
      }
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
  color: "neutral",
  icon: "default",
  body: "Old note",
  created: "2026-12-29T00:00:00Z",
  updated: "2026-12-29T00:00:00Z",
};

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  state = "inactive";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;

  constructor() {
    FakeMediaRecorder.instances.push(this);
  }

  start() {
    this.state = "recording";
  }

  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["audio"], { type: "audio/webm" }) });
    this.onstop?.();
  }
}

function setMediaDevices(value: unknown) {
  Object.defineProperty(navigator, "mediaDevices", { value, configurable: true });
}

describe("NoteEditorPage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(api.patchNode).mockReset();
    vi.mocked(api.patchNode).mockResolvedValue({ ...node, body: "saved" });
    vi.mocked(api.uploadAttachment).mockReset();
    vi.mocked(api.captureLink).mockReset();
    FakeMediaRecorder.instances = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    setMediaDevices(undefined);
  });

  it("marks the editor inert and aria-hidden while presentation is active", () => {
    const props = {
      node,
      onClose: vi.fn(),
      onChanged: vi.fn(),
      onError: vi.fn(),
    };
    const { rerender, container } = render(<NoteEditorPage {...props} />);
    const root = container.querySelector(".note-editor-page") as HTMLElement;
    expect(root).not.toHaveAttribute("inert");

    rerender(<NoteEditorPage {...props} presentation />);
    expect(root).toHaveAttribute("inert");
    expect(root).toHaveAttribute("aria-hidden", "true");
    expect(root).toHaveClass("is-presentation-hidden");

    rerender(<NoteEditorPage {...props} />);
    expect(root).not.toHaveAttribute("inert");
    expect(root).not.toHaveAttribute("aria-hidden");
    expect(root).not.toHaveClass("is-presentation-hidden");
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

  it("uploads an attachment and inserts markdown at the cursor then autosaves", async () => {
    vi.mocked(api.uploadAttachment).mockResolvedValue({
      name: "diagram.png",
      stored_name: "diagram-abcd1234.png",
      url: "/api/maps/map/attachments/diagram-abcd1234.png",
      size: 4,
    });
    render(
      <NoteEditorPage node={node} onClose={vi.fn()} onChanged={vi.fn()} onError={vi.fn()} />,
    );

    const note = screen.getByLabelText(/note/i);
    fireEvent.change(note, { target: { value: "Intro\n" } });
    const file = new File(["data"], "diagram.png", { type: "image/png" });
    const input = screen.getByLabelText("Attach file");
    fireEvent.change(input, { target: { files: [file] } });
    await act(async () => {
      await Promise.resolve();
    });

    expect(api.uploadAttachment).toHaveBeenCalledWith("map", file);
    expect((input as HTMLInputElement).value).toBe("");
    expect(note).toHaveValue(
      "Intro\n![diagram.png](/api/maps/map/attachments/diagram-abcd1234.png)",
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(api.patchNode).toHaveBeenCalledWith("n-abc123", {
      title: "Streak counter",
      body: "Intro\n![diagram.png](/api/maps/map/attachments/diagram-abcd1234.png)",
      draft: false,
    });
  });

  it("uploads a sketch image and inserts a Sketch embed then autosaves", async () => {
    vi.mocked(api.uploadAttachment).mockResolvedValue({
      name: "sketch.png",
      stored_name: "sketch-abcd1234.png",
      url: "/api/maps/map/attachments/sketch-abcd1234.png",
      size: 4,
    });
    render(
      <NoteEditorPage node={node} onClose={vi.fn()} onChanged={vi.fn()} onError={vi.fn()} />,
    );

    const note = screen.getByLabelText(/note/i);
    fireEvent.change(note, { target: { value: "Sketch:\n" } });
    const file = new File(["img"], "photo.jpg", { type: "image/jpeg" });
    const input = screen.getByLabelText("Sketch image");
    fireEvent.change(input, { target: { files: [file] } });
    await act(async () => {
      await Promise.resolve();
    });

    expect(api.uploadAttachment).toHaveBeenCalledWith("map", file);
    expect((input as HTMLInputElement).value).toBe("");
    expect(note).toHaveValue(
      "Sketch:\n![Sketch](/api/maps/map/attachments/sketch-abcd1234.png)",
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(api.patchNode).toHaveBeenCalledWith("n-abc123", {
      title: "Streak counter",
      body: "Sketch:\n![Sketch](/api/maps/map/attachments/sketch-abcd1234.png)",
      draft: false,
    });
  });

  it("uploads a non-image file as a normal markdown link", async () => {
    vi.mocked(api.uploadAttachment).mockResolvedValue({
      name: "notes.pdf",
      stored_name: "notes-abcd1234.pdf",
      url: "/api/maps/map/attachments/notes-abcd1234.pdf",
      size: 4,
    });
    render(
      <NoteEditorPage node={node} onClose={vi.fn()} onChanged={vi.fn()} onError={vi.fn()} />,
    );
    const note = screen.getByLabelText(/note/i);
    fireEvent.change(note, { target: { value: "" } });
    const file = new File(["data"], "notes.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("Attach file"), { target: { files: [file] } });
    await act(async () => {
      await Promise.resolve();
    });
    expect(note).toHaveValue("[notes.pdf](/api/maps/map/attachments/notes-abcd1234.pdf)");
  });

  it("captures a link and inserts its title and description", async () => {
    vi.mocked(api.captureLink).mockResolvedValue({
      url: "https://example.com/article",
      title: "Title",
      description: "",
    });
    render(
      <NoteEditorPage node={node} onClose={vi.fn()} onChanged={vi.fn()} onError={vi.fn()} />,
    );
    const note = screen.getByLabelText(/note/i);
    fireEvent.change(note, { target: { value: "" } });

    fireEvent.click(screen.getByRole("button", { name: "Add link" }));
    fireEvent.change(screen.getByLabelText("Link URL"), {
      target: { value: "https://example.com/article" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(api.captureLink).toHaveBeenCalledWith("https://example.com/article");
    expect(note).toHaveValue("[Title](https://example.com/article)");
    expect(screen.queryByLabelText("Link URL")).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(api.patchNode).toHaveBeenCalledWith("n-abc123", {
      title: "Streak counter",
      body: "[Title](https://example.com/article)",
      draft: false,
    });
  });

  it("adds the link description on a following line when present", async () => {
    vi.mocked(api.captureLink).mockResolvedValue({
      url: "https://example.com/article",
      title: "Title",
      description: "A short excerpt",
    });
    render(
      <NoteEditorPage node={node} onClose={vi.fn()} onChanged={vi.fn()} onError={vi.fn()} />,
    );
    const note = screen.getByLabelText(/note/i);
    fireEvent.change(note, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Add link" }));
    fireEvent.change(screen.getByLabelText("Link URL"), {
      target: { value: "https://example.com/article" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(note).toHaveValue("[Title](https://example.com/article)\n\nA short excerpt");
  });

  it("shows a disabled voice memo control when media recording is unsupported", () => {
    vi.stubGlobal("MediaRecorder", undefined);
    setMediaDevices(undefined);
    render(
      <NoteEditorPage node={node} onClose={vi.fn()} onChanged={vi.fn()} onError={vi.fn()} />,
    );
    expect(screen.getByRole("button", { name: "Voice memo" })).toBeDisabled();
    expect(
      screen.getByText("Voice memos aren't supported in this browser."),
    ).toBeInTheDocument();
  });

  it("records a voice memo, uploads it on stop, and inserts a link", async () => {
    const track = { stop: vi.fn() };
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [track] });
    vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
    setMediaDevices({ getUserMedia });
    vi.mocked(api.uploadAttachment).mockResolvedValue({
      name: "voice-memo.webm",
      stored_name: "voice-memo-abcd1234.webm",
      url: "/api/maps/map/attachments/voice-memo-abcd1234.webm",
      size: 5,
    });
    render(
      <NoteEditorPage node={node} onClose={vi.fn()} onChanged={vi.fn()} onError={vi.fn()} />,
    );
    const note = screen.getByLabelText(/note/i);
    fireEvent.change(note, { target: { value: "" } });

    fireEvent.click(screen.getByRole("button", { name: "Voice memo" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(track.stop).toHaveBeenCalled();
    expect(api.uploadAttachment).toHaveBeenCalledWith(
      "map",
      expect.objectContaining({ name: "voice-memo.webm" }),
    );
    expect(note).toHaveValue(
      "[Voice memo](/api/maps/map/attachments/voice-memo-abcd1234.webm)",
    );
  });

  it("cancels a voice memo without uploading", async () => {
    const track = { stop: vi.fn() };
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [track] });
    vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
    setMediaDevices({ getUserMedia });
    render(
      <NoteEditorPage node={node} onClose={vi.fn()} onChanged={vi.fn()} onError={vi.fn()} />,
    );
    const note = screen.getByLabelText(/note/i);
    fireEvent.change(note, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Voice memo" }));
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(track.stop).toHaveBeenCalled();
    expect(api.uploadAttachment).not.toHaveBeenCalled();
    expect(note).toHaveValue("");
    expect(screen.getByRole("button", { name: "Voice memo" })).toBeInTheDocument();
  });

  it("renders relative attachment images and links in preview", () => {
    const mediaNode = {
      ...node,
      body: "![diagram](/api/maps/map/attachments/diagram-abcd1234.png)\n[notes](/api/maps/map/attachments/notes-abcd1234.pdf)",
    };
    render(
      <NoteEditorPage node={mediaNode} onClose={vi.fn()} onChanged={vi.fn()} onError={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /preview/i }));
    const img = screen.getByRole("img");
    expect(img).toHaveAttribute("src", "/api/maps/map/attachments/diagram-abcd1234.png");
    const link = screen.getByRole("link", { name: "notes" });
    expect(link).toHaveAttribute("href", "/api/maps/map/attachments/notes-abcd1234.pdf");
  });

  it("inserts at a mid-text cursor twice in a row", async () => {
    vi.mocked(api.uploadAttachment)
      .mockResolvedValueOnce({
        name: "a.png",
        stored_name: "a-12345678.png",
        url: "/api/maps/map/attachments/a-12345678.png",
        size: 4,
      })
      .mockResolvedValueOnce({
        name: "b.txt",
        stored_name: "b-12345678.txt",
        url: "/api/maps/map/attachments/b-12345678.txt",
        size: 4,
      });
    render(
      <NoteEditorPage node={node} onClose={vi.fn()} onChanged={vi.fn()} onError={vi.fn()} />,
    );
    const note = screen.getByLabelText(/note/i) as HTMLTextAreaElement;
    fireEvent.change(note, { target: { value: "Hello world" } });
    note.setSelectionRange(5, 5);
    fireEvent.select(note);

    fireEvent.change(screen.getByLabelText("Attach file"), {
      target: { files: [new File(["a"], "a.png", { type: "image/png" })] },
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(note).toHaveValue("Hello![a.png](/api/maps/map/attachments/a-12345678.png) world");

    fireEvent.change(screen.getByLabelText("Attach file"), {
      target: { files: [new File(["b"], "b.txt", { type: "text/plain" })] },
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(note).toHaveValue(
      "Hello![a.png](/api/maps/map/attachments/a-12345678.png)[b.txt](/api/maps/map/attachments/b-12345678.txt) world",
    );
  });

  it("escapes closing brackets and newlines in link titles", async () => {
    vi.mocked(api.captureLink).mockResolvedValue({
      url: "https://example.com",
      title: "A ] title\nnext",
      description: "",
    });
    render(
      <NoteEditorPage node={node} onClose={vi.fn()} onChanged={vi.fn()} onError={vi.fn()} />,
    );
    const note = screen.getByLabelText(/note/i);
    fireEvent.change(note, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Add link" }));
    fireEvent.change(screen.getByLabelText("Link URL"), {
      target: { value: "https://example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(note).toHaveValue("[A \\] title next](https://example.com)");
  });

  it("keeps action errors separate from note save state", async () => {
    const onError = vi.fn();
    vi.mocked(api.captureLink).mockRejectedValue(new Error("capture failed"));
    render(
      <NoteEditorPage node={node} onClose={vi.fn()} onChanged={vi.fn()} onError={onError} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add link" }));
    fireEvent.change(screen.getByLabelText("Link URL"), {
      target: { value: "https://example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(onError).toHaveBeenCalledWith("capture failed");
    expect(screen.getByRole("alert")).toHaveTextContent("capture failed");
    expect(screen.queryByText("Could not save")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry save" })).not.toBeInTheDocument();
  });

  it("stops mic tracks and returns to idle when the recorder constructor throws", async () => {
    const track = { stop: vi.fn() };
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [track] });
    class ThrowingRecorder {
      constructor() {
        throw new Error("recorder unavailable");
      }
    }
    const onError = vi.fn();
    vi.stubGlobal("MediaRecorder", ThrowingRecorder);
    setMediaDevices({ getUserMedia });
    render(
      <NoteEditorPage node={node} onClose={vi.fn()} onChanged={vi.fn()} onError={onError} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Voice memo" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(track.stop).toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith("recorder unavailable");
    expect(screen.getByRole("alert")).toHaveTextContent("recorder unavailable");
    expect(screen.getByRole("button", { name: "Voice memo" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Stop" })).not.toBeInTheDocument();
  });

  it("stops mic tracks and returns to idle when recorder.start throws", async () => {
    const track = { stop: vi.fn() };
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [track] });
    class FailingStartRecorder {
      state = "inactive";
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        throw new Error("start failed");
      }
      stop() {}
    }
    const onError = vi.fn();
    vi.stubGlobal("MediaRecorder", FailingStartRecorder);
    setMediaDevices({ getUserMedia });
    render(
      <NoteEditorPage node={node} onClose={vi.fn()} onChanged={vi.fn()} onError={onError} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Voice memo" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(track.stop).toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith("start failed");
    expect(screen.getByRole("alert")).toHaveTextContent("start failed");
    expect(screen.getByRole("button", { name: "Voice memo" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Stop" })).not.toBeInTheDocument();
  });
});
