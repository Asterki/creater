import type { HermesOptions } from "./hermes";
import type {
  AppSettings,
  AppSettingsPatch,
  Attachment,
  DecisionSummary,
  HermesTestPayload,
  LinkRel,
  MapRecord,
  MapSnapshot,
  MapStatus,
  MapSummary,
  NodeColor,
  NodeIcon,
  NodeRecord,
  NodeStatus,
  NodeSummary,
  NodeType,
  OpenQuestion,
  RediscoveryResult,
  RelatedNode,
  SearchResult,
  SnapshotDiff,
  SynthesisResult,
  SynthesisStyle,
  UndoResult,
} from "./types";

export interface MapHealthNode {
  id: string;
  title: string;
  type: NodeType;
  status: NodeStatus;
  snippet: string;
}

export interface MapHealthContradiction {
  left: MapHealthNode;
  right: MapHealthNode;
  reason: string;
}

export interface MapHealth {
  open_questions: MapHealthNode[];
  orphans: MapHealthNode[];
  contradictions: MapHealthContradiction[];
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new Error("Could not reach the Creater server.");
  }
  let data: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string"
        ? (data as { error: string }).error
        : `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data as T;
}

export const api = {
  listMaps: () => request<MapSummary[]>("/api/maps"),
  createMap: (
    title: string,
    seed: string,
    options?: { status?: MapStatus; tags?: string[] },
  ) =>
    request<MapRecord>("/api/maps", {
      method: "POST",
      body: JSON.stringify({ title, seed, ...options }),
    }),
  getMap: (mapId: string) => request<MapRecord>(`/api/maps/${encodeURIComponent(mapId)}`),
  getMapHealth: (mapId: string) =>
    request<MapHealth>(`/api/maps/${encodeURIComponent(mapId)}/health`),
  listQuestions: async () =>
    (await request<{ questions: OpenQuestion[] }>("/api/questions")).questions,
  rediscovery: (options?: { limit?: number; seed?: number }) => {
    const params = new URLSearchParams();
    if (options?.limit !== undefined) params.set("limit", String(options.limit));
    if (options?.seed !== undefined) params.set("seed", String(options.seed));
    const query = params.toString();
    return request<RediscoveryResult>(`/api/rediscovery${query ? `?${query}` : ""}`);
  },
  search: async (
    query: string,
    filters?: { map_id?: string; type?: NodeType; status?: NodeStatus; tag?: string },
  ) => {
    const params = new URLSearchParams({ q: query });
    for (const [key, value] of Object.entries(filters ?? {})) {
      if (value) params.set(key, value);
    }
    return (await request<{ results: SearchResult[] }>(`/api/search?${params.toString()}`))
      .results;
  },
  listDecisions: async (mapId: string) =>
    (
      await request<{ decisions: DecisionSummary[] }>(
        `/api/maps/${encodeURIComponent(mapId)}/decisions`,
      )
    ).decisions,
  patchMap: (
    mapId: string,
    changes: { status?: MapStatus; tags?: string[]; outcome?: string },
  ) =>
    request<Omit<MapRecord, "seed" | "nodes">>(`/api/maps/${encodeURIComponent(mapId)}`, {
      method: "PATCH",
      body: JSON.stringify(changes),
    }),
  packageMap: (mapId: string) =>
    request<{ path: string; text: string }>(`/api/maps/${encodeURIComponent(mapId)}/package`, {
      method: "POST",
    }),
  forkMap: (mapId: string, title?: string) =>
    request<MapRecord>(`/api/maps/${encodeURIComponent(mapId)}/fork`, {
      method: "POST",
      body: JSON.stringify(title === undefined ? {} : { title }),
    }),
  listSnapshots: (mapId: string) =>
    request<MapSnapshot[]>(`/api/maps/${encodeURIComponent(mapId)}/snapshots`),
  createSnapshot: (mapId: string, label?: string) =>
    request<MapSnapshot>(`/api/maps/${encodeURIComponent(mapId)}/snapshots`, {
      method: "POST",
      body: JSON.stringify(label === undefined ? {} : { label }),
    }),
  restoreSnapshot: (mapId: string, snapshotId: string) =>
    request<MapRecord>(
      `/api/maps/${encodeURIComponent(mapId)}/snapshots/${encodeURIComponent(snapshotId)}/restore`,
      { method: "POST" },
    ),
  compareSnapshot: (mapId: string, snapshotId: string) =>
    request<SnapshotDiff>(
      `/api/maps/${encodeURIComponent(mapId)}/snapshots/${encodeURIComponent(snapshotId)}/compare`,
    ),
  undoMap: (mapId: string) =>
    request<UndoResult>(`/api/maps/${encodeURIComponent(mapId)}/undo`, { method: "POST" }),
  redoMap: (mapId: string) =>
    request<UndoResult>(`/api/maps/${encodeURIComponent(mapId)}/redo`, { method: "POST" }),
  synthesizeMap: (
    mapId: string,
    options?: { node_ids?: string[]; style?: SynthesisStyle },
  ) =>
    request<SynthesisResult>(`/api/maps/${encodeURIComponent(mapId)}/synthesis`, {
      method: "POST",
      body: JSON.stringify(options ?? {}),
    }),
  getNode: (nodeId: string) => request<NodeRecord>(`/api/nodes/${encodeURIComponent(nodeId)}`),
  relatedNodes: async (nodeId: string, limit?: number) => {
    const params = new URLSearchParams();
    if (limit !== undefined) params.set("limit", String(limit));
    const query = params.toString();
    return (
      await request<{ related: RelatedNode[] }>(
        `/api/nodes/${encodeURIComponent(nodeId)}/related${query ? `?${query}` : ""}`,
      )
    ).related;
  },
  patchNode: (nodeId: string, changes: Record<string, unknown>) =>
    request<NodeRecord>(`/api/nodes/${encodeURIComponent(nodeId)}`, {
      method: "PATCH",
      body: JSON.stringify(changes),
    }),
  addNode: (mapId: string, payload: {
    type: NodeType;
    title: string;
    body?: string;
    parent?: string | null;
    edges?: { to: string; rel: LinkRel }[];
    draft?: boolean;
    color?: NodeColor;
    icon?: NodeIcon;
  }) =>
    request<NodeRecord>(`/api/maps/${encodeURIComponent(mapId)}/nodes`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteNode: (nodeId: string) =>
    request<{ deleted: string }>(`/api/nodes/${encodeURIComponent(nodeId)}`, { method: "DELETE" }),
  answerQuestion: (nodeId: string, answer: string) =>
    request<NodeRecord>(`/api/nodes/${encodeURIComponent(nodeId)}/answer`, {
      method: "POST",
      body: JSON.stringify({ answer }),
    }),
  linkNodes: (from: string, to: string, rel: LinkRel) =>
    request<NodeSummary>("/api/links", {
      method: "POST",
      body: JSON.stringify({ from, to, rel }),
    }),
  unlinkNodes: (from: string, to: string, rel: LinkRel) =>
    request<NodeSummary>("/api/links", {
      method: "DELETE",
      body: JSON.stringify({ from, to, rel }),
    }),
  getSettings: () => request<AppSettings>("/api/settings"),
  patchSettings: (patch: AppSettingsPatch) =>
    request<AppSettings>("/api/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  testHermesSettings: (payload: HermesTestPayload) =>
    request<HermesOptions>("/api/settings/hermes/test", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  importSettingsData: (file: File) =>
    request<AppSettings>("/api/settings/data/import", {
      method: "POST",
      headers: { "Content-Type": "application/zip" },
      body: file,
    }),
  uploadAttachment: (mapId: string, file: File) =>
    request<Attachment>(
      `/api/maps/${encodeURIComponent(mapId)}/attachments?filename=${encodeURIComponent(file.name)}`,
      {
        method: "POST",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      },
    ),
  attachmentUrl: (mapId: string, storedName: string) =>
    `/api/maps/${encodeURIComponent(mapId)}/attachments/${encodeURIComponent(storedName)}`,
  captureLink: (url: string) =>
    request<{ url: string; title: string; description: string }>("/api/capture/link", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),
};

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "Something went wrong.";
}
