import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HermesDock } from "./HermesDock";
import {
  getHermesMessages,
  getHermesOptions,
  resolveHermesApproval,
  streamHermes,
  type HermesEvent,
  type HermesOptions,
} from "../hermes";

vi.mock("../hermes", () => ({
  getHermesOptions: vi.fn(),
  getHermesMessages: vi.fn(),
  streamHermes: vi.fn(),
  resolveHermesApproval: vi.fn(),
}));

const availableOptions: HermesOptions = {
  available: true,
  current_model: "deepseek-v4.1-flash",
  current_provider: "opencode-go",
  providers: [
    {
      id: "opencode-go",
      label: "OpenCode Go",
      models: ["deepseek-v4.1-flash", "other-model"],
    },
  ],
};

function renderDock(open = true) {
  return render(<HermesDock mapId="map-1" open={open} onOpenChange={vi.fn()} />);
}

describe("HermesDock", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(getHermesOptions).mockReset().mockResolvedValue(availableOptions);
    vi.mocked(getHermesMessages).mockReset().mockResolvedValue([]);
    vi.mocked(resolveHermesApproval).mockReset().mockResolvedValue(undefined);
    vi.mocked(streamHermes).mockReset();
  });

  it("prefills, focuses and opens for a new prompt request without sending", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <HermesDock mapId="map-1" open={false} onOpenChange={onOpenChange} />,
    );

    rerender(
      <HermesDock
        mapId="map-1"
        open
        onOpenChange={onOpenChange}
        promptRequest={{ id: 1, text: "Thinking move: Expand" }}
      />,
    );

    const input = await screen.findByPlaceholderText(/ask hermes/i);
    expect(input).toHaveValue("Thinking move: Expand");
    await waitFor(() => expect(input).toHaveFocus());
    expect(streamHermes).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("shows the reason and disables input when Hermes is unavailable", async () => {
    vi.mocked(getHermesOptions).mockResolvedValue({
      available: false,
      reason: "Hermes is not configured.",
      current_model: null,
      current_provider: null,
      providers: [],
    });
    renderDock();
    expect(await screen.findByText("Hermes is not configured.")).toBeInTheDocument();
    expect(screen.getByLabelText("Ask Hermes")).toBeDisabled();
  });

  it("loads history, sends a message and streams the reply", async () => {
    vi.mocked(getHermesMessages).mockResolvedValue([
      { role: "user", content: "Old question" },
      { role: "assistant", content: "Old answer" },
    ]);
    vi.mocked(streamHermes).mockImplementation(async function* (): AsyncGenerator<HermesEvent> {
      yield { type: "session", session_id: "creater-map-1" };
      yield { type: "text", text: "Working on it." };
      yield { type: "done", content: "Working on it." };
    });
    const { unmount } = renderDock();
    expect(await screen.findByText("Old answer")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Ask Hermes"), { target: { value: "New question" } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    expect(await screen.findByText("Working on it.")).toBeInTheDocument();
    expect(streamHermes).toHaveBeenCalledWith(
      "map-1",
      { message: "New question", provider: "opencode-go", model: "deepseek-v4.1-flash" },
      expect.any(AbortSignal),
    );

    unmount();
    renderDock();
    await waitFor(() => expect(getHermesMessages).toHaveBeenCalledTimes(2));
  });

  it("sends the chosen provider, model and reasoning settings", async () => {
    vi.mocked(streamHermes).mockImplementation(async function* (): AsyncGenerator<HermesEvent> {
      yield { type: "text", text: "Done" };
      yield { type: "done", content: "Done" };
    });
    renderDock();
    await waitFor(() => expect(getHermesOptions).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /model/i }));
    fireEvent.change(screen.getByLabelText("Provider"), { target: { value: "opencode-go" } });
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "other-model" } });
    fireEvent.change(screen.getByLabelText("Reasoning"), { target: { value: "high" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    fireEvent.change(screen.getByLabelText("Ask Hermes"), { target: { value: "hello" } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    expect(await screen.findByText("Done")).toBeInTheDocument();
    expect(streamHermes).toHaveBeenCalledWith(
      "map-1",
      {
        message: "hello",
        provider: "opencode-go",
        model: "other-model",
        reasoning: "high",
      },
      expect.any(AbortSignal),
    );
  });

  it("renders approval requests and resolves them with Approve once or Deny", async () => {
    vi.mocked(streamHermes).mockImplementation(async function* (): AsyncGenerator<HermesEvent> {
      yield {
        type: "approval",
        run_id: "run-1",
        request_id: "req-1",
        command: "rm -rf /",
        choices: ["once", "deny"],
      };
      yield { type: "done", content: "" };
    });
    renderDock();
    await waitFor(() => expect(getHermesOptions).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText("Ask Hermes"), { target: { value: "clean up" } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    expect(await screen.findByText("rm -rf /")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /approve once/i }));
    await waitFor(() =>
      expect(resolveHermesApproval).toHaveBeenCalledWith("run-1", "req-1", "once"),
    );
  });

  it("keeps an approval unresolved and retryable when resolving fails", async () => {
    vi.mocked(resolveHermesApproval).mockRejectedValue(new Error("Approval expired"));
    vi.mocked(streamHermes).mockImplementation(async function* (): AsyncGenerator<HermesEvent> {
      yield {
        type: "approval",
        run_id: "run-1",
        request_id: "req-1",
        command: "rm -rf /",
        choices: ["once", "deny"],
      };
      yield { type: "done", content: "" };
    });
    renderDock();
    await waitFor(() => expect(getHermesOptions).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText("Ask Hermes"), { target: { value: "clean up" } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    expect(await screen.findByText("rm -rf /")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /approve once/i }));
    expect(await screen.findByText("Approval expired")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /approve once/i })).toBeEnabled();
    expect(screen.queryByText("Approved once")).not.toBeInTheDocument();
  });

  it("stops streaming and returns to idle when Stop is clicked", async () => {
    let captured: AbortSignal | undefined;
    vi.mocked(streamHermes).mockImplementation(async function* (
      _mapId: string,
      _request: unknown,
      signal: AbortSignal,
    ): AsyncGenerator<HermesEvent> {
      captured = signal;
      yield { type: "text", text: "Streaming" };
      await new Promise<void>((_resolve, reject) => {
        signal.addEventListener("abort", () =>
          reject(new DOMException("Aborted", "AbortError")),
        );
      });
    });
    renderDock();
    await waitFor(() => expect(getHermesOptions).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText("Ask Hermes"), { target: { value: "hello" } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    expect(await screen.findByText("Streaming")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^stop$/i }));
    expect(captured?.aborted).toBe(true);
    await waitFor(() => expect(screen.getByLabelText("Ask Hermes")).not.toBeDisabled());
    expect(screen.queryByRole("button", { name: /^stop$/i })).not.toBeInTheDocument();
  });

  it("displays stream errors and ignores empty input", async () => {
    vi.mocked(streamHermes).mockImplementation(async function* (): AsyncGenerator<HermesEvent> {
      yield { type: "error", message: "Hermes fell over." };
      yield { type: "done", content: "" };
    });
    renderDock();
    await waitFor(() => expect(getHermesOptions).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText("Ask Hermes"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    expect(streamHermes).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Ask Hermes"), { target: { value: "hello" } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    expect(await screen.findByText("Hermes fell over.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Ask Hermes")).not.toBeDisabled());
  });
});
