import { useMemo } from "react";
import MarkdownIt from "markdown-it";

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
  typographer: false,
});

export function MarkdownView({ source }: { source: string }) {
  const html = useMemo(() => md.render(source || ""), [source]);
  if (!source.trim()) {
    return <p className="markdown-empty">No note yet.</p>;
  }
  return <div className="markdown-body" dangerouslySetInnerHTML={{ __html: html }} />;
}
