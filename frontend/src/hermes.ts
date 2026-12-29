export interface HermesOptions {
  available: boolean;
  reason?: string;
  current_model: string | null;
  current_provider: string | null;
  providers: { id: string; label: string; models: string[] }[];
}

export interface HermesRequest {
  message: string;
  model?: string;
  provider?: string;
  reasoning?: string;
}

export type HermesEvent =
  | { type: "session"; session_id: string }
  | { type: "text"; text: string }
  | { type: "tool"; name: string; status: string; preview?: string }
  | { type: "approval"; run_id: string; request_id?: string; command: string; choices: string[] }
  | { type: "done"; content?: string }
  | { type: "error"; message: string };

async function failureMessage(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as {
      error?: string | { message?: string };
    };
    if (typeof payload.error === "string") return payload.error;
    if (payload.error && typeof payload.error.message === "string") {
      return payload.error.message;
    }
  } catch {
    // Fall through to a generic message.
  }
  return `Request failed (${response.status})`;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new Error("Could not reach the Creater server.");
  }
  if (!response.ok) throw new Error(await failureMessage(response));
  return (await response.json()) as T;
}

export function getHermesOptions(): Promise<HermesOptions> {
  return requestJson<HermesOptions>("/api/hermes/options");
}

export async function getHermesMessages(
  mapId: string,
): Promise<{ role: string; content: string }[]> {
  const payload = await requestJson<{ messages: { role: string; content: string }[] }>(
    `/api/maps/${encodeURIComponent(mapId)}/hermes/messages`,
  );
  return payload.messages;
}

export async function resolveHermesApproval(
  runId: string,
  requestId: string | undefined,
  choice: "once" | "deny",
): Promise<void> {
  await requestJson<{ ok: boolean }>("/api/hermes/approval", {
    method: "POST",
    body: JSON.stringify({
      run_id: runId,
      ...(requestId ? { request_id: requestId } : {}),
      choice,
    }),
  });
}

export async function* streamHermes(
  mapId: string,
  request: HermesRequest,
  signal: AbortSignal,
): AsyncGenerator<HermesEvent> {
  if (signal.aborted) return;
  let response: Response;
  try {
    response = await fetch(`/api/maps/${encodeURIComponent(mapId)}/hermes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify(request),
      signal,
    });
  } catch (error) {
    if (signal.aborted) return;
    throw error instanceof Error ? error : new Error("Could not reach the Creater server.");
  }
  if (!response.ok) throw new Error(await failureMessage(response));
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      if (signal.aborted) return;
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split("\n\n");
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        if (signal.aborted) return;
        const data = frame
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (!data) continue;
        try {
          yield JSON.parse(data) as HermesEvent;
        } catch {
          // Ignore malformed frames; the server emits structured JSON.
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
