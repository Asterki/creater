import {
  Check,
  Circle,
  FileText,
  FolderKanban,
  GitFork,
  Lightbulb,
  MessageCircleQuestion,
  ScrollText,
  Split,
} from "lucide-react";
import type { NodeStatus, NodeType } from "../types";

export function NodeTypeIcon({ type, size = 15 }: { type: NodeType; size?: number }) {
  const props = { size, strokeWidth: 1.8, "aria-hidden": true } as const;
  switch (type) {
    case "idea":
      return <Lightbulb {...props} />;
    case "question":
      return <MessageCircleQuestion {...props} />;
    case "decision":
      return <Split {...props} />;
    case "evidence":
      return <FileText {...props} />;
    case "branch":
      return <GitFork {...props} />;
    case "brief":
      return <ScrollText {...props} />;
    case "project":
      return <FolderKanban {...props} />;
    case "concept":
    default:
      return <Circle {...props} />;
  }
}

export function StatusGlyph({ status }: { status: NodeStatus }) {
  if (status === "answered") {
    return <Check size={14} strokeWidth={2.4} aria-hidden="true" />;
  }
  return null;
}
