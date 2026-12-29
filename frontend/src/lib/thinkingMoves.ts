import type { NodeType } from "../types";

export type ThinkingScope = "node" | "map";

export type ThinkingMoveId =
  | "expand"
  | "challenge"
  | "missing-questions"
  | "split"
  | "steelman"
  | "analogies"
  | "change-mind"
  | "evidence"
  | "spar"
  | "gaps"
  | "cluster"
  | "structure"
  | "interview";

export interface ThinkingMoveContext {
  mapTitle: string;
  nodeId?: string;
  nodeTitle?: string;
  nodeType?: NodeType;
}

export interface ThinkingMove {
  id: ThinkingMoveId;
  label: string;
  scope: ThinkingScope;
  nodeTypes?: NodeType[];
  prompt: (context: ThinkingMoveContext) => string;
}

function composePrompt(instruction: string, context: ThinkingMoveContext): string {
  const lines = [`Map: ${context.mapTitle}`];
  if (context.nodeId) lines.push(`Node id: ${context.nodeId}`);
  if (context.nodeTitle) lines.push(`Node title: ${context.nodeTitle}`);
  if (context.nodeType) lines.push(`Node type: ${context.nodeType}`);
  return [
    ...lines,
    instruction,
    "Use Creater MCP tools to explore the map and create draft nodes with add_node(..., draft=True), keeping every new node draft=true.",
    "Do not edit existing nodes; leave review to me.",
  ].join("\n");
}

function move(
  id: ThinkingMoveId,
  label: string,
  scope: ThinkingScope,
  instruction: string,
): ThinkingMove {
  return { id, label, scope, prompt: (context) => composePrompt(instruction, context) };
}

function interviewPrompt(context: ThinkingMoveContext): string {
  return [
    `Map: ${context.mapTitle}`,
    "Interview me one question at a time about this map.",
    "Use Creater MCP tools to record and answer nodes, creating draft nodes with add_node(..., draft=True) and keeping every new node draft=true.",
    "Stop for approval before any tool that changes existing nodes; never approve on my behalf.",
  ].join("\n");
}

export const THINKING_MOVES: ThinkingMove[] = [
  {
    id: "interview",
    label: "Interview me",
    scope: "map",
    prompt: interviewPrompt,
  },
  move("expand", "Expand", "node", "Expand this node into distinct sub-points and implications."),
  move("challenge", "Challenge", "node", "Challenge the assumptions and reasoning in this node."),
  move("missing-questions", "Find missing questions", "node", "Identify the missing questions this node raises."),
  move("split", "Split", "node", "Split this node into clearer, separate nodes."),
  move("steelman", "Steelman", "node", "Build the strongest possible version of this node's case."),
  move("analogies", "Find analogies", "node", "Find analogies and parallels from other domains."),
  move("change-mind", "What would change my mind", "node", "Describe what evidence would change my mind about this."),
  move("evidence", "Find evidence", "node", "Find evidence that supports or contradicts this node."),
  move("spar", "Spar", "map", "Spar with me about the map as a whole and test its thesis."),
  move("gaps", "Find gaps", "map", "Find gaps and blind spots across the map."),
  move("cluster", "Cluster themes", "map", "Cluster related nodes across the map into themes."),
  move("structure", "Propose structure", "map", "Propose a clearer structure for the map."),
];

export function movesFor(scope: ThinkingScope, nodeType?: NodeType): ThinkingMove[] {
  return THINKING_MOVES.filter(
    (item) =>
      item.scope === scope &&
      (!nodeType || !item.nodeTypes || item.nodeTypes.includes(nodeType)),
  );
}

export function buildThinkingPrompt(id: ThinkingMoveId, context: ThinkingMoveContext): string {
  const item = THINKING_MOVES.find((candidate) => candidate.id === id);
  if (!item) throw new Error("Unknown thinking move");
  return item.prompt(context);
}
