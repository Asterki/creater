export const MAP_STATUSES = ["shaping", "parked", "committed", "archived"] as const;
export const NODE_TYPES = [
  "idea",
  "concept",
  "question",
  "decision",
  "evidence",
  "branch",
  "brief",
  "project",
] as const;
export const NODE_STATUSES = ["active", "answered", "parked", "rejected", "committed"] as const;
export const NODE_COLORS = ["neutral", "green", "blue", "purple", "amber", "red"] as const;
export const NODE_ICONS = [
  "default",
  "lightbulb",
  "question",
  "decision",
  "evidence",
  "branch",
  "star",
  "flag",
] as const;
export const LINK_RELS = [
  "leads-to",
  "depends-on",
  "blocks",
  "supports",
  "answers",
  "source-of",
  "opposes",
  "assumes",
  "alternative",
  "questions",
  "related",
] as const;

export type MapStatus = (typeof MAP_STATUSES)[number];
export type NodeType = (typeof NODE_TYPES)[number];
export type NodeStatus = (typeof NODE_STATUSES)[number];
export type NodeColor = (typeof NODE_COLORS)[number];
export type NodeIcon = (typeof NODE_ICONS)[number];
export type LinkRel = (typeof LINK_RELS)[number];
export type SynthesisStyle = "brief" | "outline" | "decision-memo" | "research-summary";

export interface SynthesisResult {
  markdown: string;
}

export interface Attachment {
  name: string;
  stored_name: string;
  url: string;
  size: number;
}

export interface Edge {
  to: string;
  rel: LinkRel;
}

export interface NodeSummary {
  id: string;
  map: string;
  type: NodeType;
  status: NodeStatus;
  title: string;
  snippet: string;
  parent: string | null;
  edges: Edge[];
  draft: boolean;
  pos: [number, number] | null;
  answered_at?: string | null;
  rejected_reason?: string | null;
  tags: string[];
  color: NodeColor;
  icon: NodeIcon;
}

export interface NodeRecord extends NodeSummary {
  body: string;
  created: string;
  updated: string;
}

export interface MapSummary {
  id: string;
  title: string;
  status: MapStatus;
  created: string;
  updated: string;
  tags: string[];
  outcome: string;
  node_count: number;
}

export interface MapRecord extends Omit<MapSummary, "node_count"> {
  seed: string;
  nodes: NodeSummary[];
}

export interface MapSnapshot {
  id: string;
  label: string;
  created: string;
  node_count: number;
}

export interface SnapshotDiffChange {
  id: string;
  title: string;
  fields: string[];
}

export interface SnapshotDiff {
  added: Omit<NodeRecord, "snippet">[];
  removed: Omit<NodeRecord, "snippet">[];
  changed: SnapshotDiffChange[];
}

export type UndoResult = MapRecord;

export interface OpenQuestion {
  id: string;
  map_id: string;
  map_title: string;
  title: string;
  snippet: string;
  created: string;
}

export interface RediscoveryNode {
  id: string;
  map_id: string;
  map_title: string;
  title: string;
  snippet: string;
}

export interface RediscoveryPair {
  left: RediscoveryNode;
  right: RediscoveryNode;
}

export interface RediscoveryRevisit {
  kind: "question" | "map";
  id: string;
  map_id: string;
  title: string;
  meta: string;
}

export interface RediscoveryResult {
  pair: RediscoveryPair | null;
  revisit: RediscoveryRevisit[];
}

export interface SearchResult {
  id: string;
  map_id: string;
  map_title: string;
  title: string;
  snippet: string;
  type: NodeType;
  status: NodeStatus;
  tags: string[];
}

export interface RelatedNode {
  id: string;
  map_id: string;
  map_title: string;
  title: string;
  snippet: string;
  score: number;
}

export interface DecisionSummary {
  id: string;
  title: string;
  status: NodeStatus;
  snippet: string;
  updated: string;
}

export interface Point {
  x: number;
  y: number;
}

export interface AppSettings {
  hermes: {
    url: string | null;
    profile: string | null;
    key_set: boolean;
  };
  data: {
    path: string;
    default_path: string;
  };
}

export interface AppSettingsPatch {
  hermes?: {
    url?: string | null;
    profile?: string | null;
    key?: string | null;
  };
  data?: {
    path: string;
  };
}

export interface HermesTestPayload {
  url?: string | null;
  profile?: string | null;
  key?: string | null;
}
