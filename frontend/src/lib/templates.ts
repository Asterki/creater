import type { MapStatus } from "../types";

export interface MapTemplate {
  id: "decision" | "research" | "project";
  label: string;
  title: string;
  seed: string;
  tags: string[];
  status: MapStatus;
}

export interface ComposerState {
  title: string;
  seed: string;
  tags: string;
  status: MapStatus;
}

export const MAP_TEMPLATES: MapTemplate[] = [
  {
    id: "decision",
    label: "Decision",
    title: "Decision to make",
    seed:
      "Decision question: What are we deciding, and why now?\n\n" +
      "Criteria:\n" +
      "- What must be true for a good outcome?\n" +
      "- What would rule an option out?\n" +
      "- What evidence do we need?",
    tags: ["decision"],
    status: "shaping",
  },
  {
    id: "research",
    label: "Research question",
    title: "Research question",
    seed:
      "Phenomenon: What are we noticing, and where does it show up?\n\n" +
      "Open questions:\n" +
      "- What do we already know?\n" +
      "- What is still unclear?\n" +
      "- What evidence would change our mind?",
    tags: ["research"],
    status: "shaping",
  },
  {
    id: "project",
    label: "Project brief",
    title: "Project brief",
    seed:
      "Goal: What are we making, and for whom?\n\n" +
      "Constraints:\n" +
      "- Time and deadline\n" +
      "- Scope and non-goals\n" +
      "- People and resources",
    tags: ["project"],
    status: "shaping",
  },
];

export function applyTemplate(template: MapTemplate | null, current: ComposerState): ComposerState {
  if (template === null) return current;
  return {
    title: template.title,
    seed: template.seed,
    tags: template.tags.join(", "),
    status: template.status,
  };
}
