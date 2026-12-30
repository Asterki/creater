import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QuickCaptureDialog } from "./QuickCaptureDialog";
import { api } from "../api";
import type { MapRecord } from "../types";

vi.mock("../api", () => ({
  api: { createMap: vi.fn() },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

const createdMap: MapRecord = {
  id: "new-map",
  title: "Idea",
  status: "shaping",
  created: "2026-12-29T00:00:00Z",
  updated: "2026-12-29T00:00:00Z",
  tags: ["inbox"],
  outcome: "",
  seed: "",
  nodes: [],
};

function Harness({
  initiallyOpen = true,
  onCreated,
}: {
  initiallyOpen?: boolean;
  onCreated: (mapId: string) => void;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open capture
      </button>
      <input aria-label="Outside field" />
      <span data-testid="open-state">{open ? "open" : "closed"}</span>
      <QuickCaptureDialog open={open} onOpenChange={setOpen} onCreated={onCreated} />
    </>
  );
}

describe("QuickCaptureDialog", () => {
  beforeEach(() => {
    vi.mocked(api.createMap).mockReset().mockResolvedValue(createdMap);
  });

  it("shows an inline error and does not call api for empty or whitespace seed", () => {
    const onCreated = vi.fn();
    render(<Harness onCreated={onCreated} />);

    fireEvent.click(screen.getByRole("button", { name: "Capture" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/add an idea/i);
    expect(api.createMap).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Quick capture"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Capture" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(api.createMap).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("creates an inbox map from the seed and calls onCreated", async () => {
    const onCreated = vi.fn();
    render(<Harness onCreated={onCreated} />);

    fireEvent.change(screen.getByLabelText("Quick capture"), {
      target: { value: "A loose thought about music" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Capture" }));

    await waitFor(() =>
      expect(api.createMap).toHaveBeenCalledWith(
        "A loose thought about music",
        "A loose thought about music",
        { tags: ["inbox"] },
      ),
    );
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("new-map"));
  });

  it("uses a trimmed custom title when provided", async () => {
    const onCreated = vi.fn();
    render(<Harness onCreated={onCreated} />);

    fireEvent.change(screen.getByLabelText("Title (optional)"), {
      target: { value: "  Chords  " },
    });
    fireEvent.change(screen.getByLabelText("Quick capture"), {
      target: { value: "  Try barre chords  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Capture" }));

    await waitFor(() =>
      expect(api.createMap).toHaveBeenCalledWith("Chords", "Try barre chords", {
        tags: ["inbox"],
      }),
    );
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("new-map"));
  });

  it("shows an api error and keeps the dialog open", async () => {
    vi.mocked(api.createMap).mockRejectedValue(new Error("server down"));
    const onCreated = vi.fn();
    render(<Harness onCreated={onCreated} />);

    fireEvent.change(screen.getByLabelText("Quick capture"), { target: { value: "Idea" } });
    fireEvent.click(screen.getByRole("button", { name: "Capture" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("server down");
    expect(onCreated).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Quick capture")).toHaveValue("Idea");
  });

  it("cancels without calling api and resets the fields and error", () => {
    const onCreated = vi.fn();
    render(<Harness onCreated={onCreated} />);

    fireEvent.click(screen.getByRole("button", { name: "Capture" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(api.createMap).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open capture" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Quick capture")).toHaveValue("");
  });

  it("closes on Escape without calling api", () => {
    const onCreated = vi.fn();
    render(<Harness onCreated={onCreated} />);

    fireEvent.change(screen.getByLabelText("Quick capture"), { target: { value: "Draft" } });
    fireEvent.keyDown(document, { key: "Escape" });

    expect(api.createMap).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Cmd", { metaKey: true }],
  ])("opens on %s+Shift+K from document", (_modifier, modifier) => {
    const onCreated = vi.fn();
    render(<Harness initiallyOpen={false} onCreated={onCreated} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.keyDown(document, { key: "k", shiftKey: true, ...modifier });

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByTestId("open-state")).toHaveTextContent("open");
  });

  it("ignores the shortcut while typing in an input or textarea", () => {
    const onCreated = vi.fn();
    render(<Harness initiallyOpen={false} onCreated={onCreated} />);
    const field = screen.getByLabelText("Outside field");

    fireEvent.keyDown(field, { key: "k", ctrlKey: true, shiftKey: true });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("open-state")).toHaveTextContent("closed");
  });

  it("does not dispatch a duplicate open when already open", () => {
    const onCreated = vi.fn();
    render(<Harness onCreated={onCreated} />);

    fireEvent.keyDown(document, { key: "K", ctrlKey: true, shiftKey: true });

    expect(screen.getByTestId("open-state")).toHaveTextContent("open");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
