import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getHermesMessages,
  getHermesOptions,
  resolveHermesApproval,
  streamHermes,
  type HermesEvent,
} from "./hermes";

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return {
    ok: true,
    status: 200,
    body: stream,
    json: async () => ({}),
    text: async () => "",
  } as unknown as Response;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    body: null,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  } as unknown as Response;
}

async function collect(gen: AsyncGenerator<HermesEvent>): Promise<HermesEvent[]> {
  const events: HermesEvent[] = [];
  for await (const event of gen) events.push(event);
  return events;
}

describe("Hermes client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads options and messages", async () => {
    const options = {
      available: true,
      current_model: "deepseek-v4.1-flash",
      current_provider: "opencode-go",
      providers: [{ id: "opencode-go", label: "OpenCode Go", models: ["m"] }],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(options))
      .mockResolvedValueOnce(jsonResponse({ messages: [{ role: "user", content: "hi" }] }));
    vi.stubGlobal("fetch", fetchMock);

    expect(await getHermesOptions()).toEqual(options);
    expect(await getHermesMessages("map-1")).toEqual([{ role: "user", content: "hi" }]);
    expect(fetchMock.mock.calls[1][0]).toBe("/api/maps/map-1/hermes/messages");
  });

  it("parses SSE frames split across chunks", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      sseResponse([
        'data: {"type":"session","session_id":"s1"}\n\ndata: {"type":"te',
        'xt","text":"Hi"}\n\n: comment\n\ndata: {"type":"done","content":""}\n\n',
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const events = await collect(
      streamHermes("map-1", { message: "hello" }, controller.signal),
    );
    expect(events).toEqual([
      { type: "session", session_id: "s1" },
      { type: "text", text: "Hi" },
      { type: "done", content: "" },
    ]);
    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ message: "hello" });
  });

  it("throws readable errors for non-ok responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ error: "Hermes is not reachable." }, 502)),
    );
    const controller = new AbortController();
    await expect(
      collect(streamHermes("map-1", { message: "hello" }, controller.signal)),
    ).rejects.toThrow("Hermes is not reachable.");
  });

  it("stops iterating when aborted", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        sseResponse([
          'data: {"type":"session","session_id":"s1"}\n\n',
          'data: {"type":"text","text":"never"}\n\n',
        ]),
      ),
    );
    const controller = new AbortController();
    const gen = streamHermes("map-1", { message: "hello" }, controller.signal);
    const first = await gen.next();
    expect(first.value).toEqual({ type: "session", session_id: "s1" });
    controller.abort();
    const second = await gen.next();
    expect(second.done).toBe(true);
  });

  it("posts approval decisions", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await resolveHermesApproval("run-1", "req-1", "once");
    const [path, init] = fetchMock.mock.calls[0];
    expect(path).toBe("/api/hermes/approval");
    expect(JSON.parse(init.body)).toEqual({
      run_id: "run-1",
      request_id: "req-1",
      choice: "once",
    });
  });
});
