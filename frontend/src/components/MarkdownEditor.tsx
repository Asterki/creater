import { useEffect, useRef } from "react";
import { basicSetup } from "codemirror";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";

interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  onSelectionChange?: (start: number, end: number) => void;
  selection?: { start: number; end: number };
  ariaLabel?: string;
  autoFocus?: boolean;
}

const editorTheme = EditorView.theme({
  "&": {
    fontSize: "13px",
    color: "var(--on-surface)",
    backgroundColor: "var(--surface-raised)",
    height: "100%",
  },
  ".cm-content": {
    fontFamily: "var(--mono)",
    lineHeight: "1.65",
    padding: "12px 0",
    caretColor: "var(--accent)",
  },
  ".cm-scroller": {
    overflow: "auto",
    fontFamily: "var(--mono)",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-gutters": {
    backgroundColor: "var(--canvas-subtle)",
    color: "var(--on-surface-faint)",
    border: "none",
    borderRight: "1px solid var(--border-subtle)",
    fontFamily: "var(--mono)",
    fontSize: "11px",
  },
  ".cm-activeLine": {
    backgroundColor: "rgba(9, 105, 218, 0.06)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "rgba(9, 105, 218, 0.08)",
  },
  ".cm-selectionBackground, ::selection": {
    backgroundColor: "rgba(9, 105, 218, 0.18) !important",
  },
  ".cm-cursor": {
    borderLeftColor: "var(--accent)",
  },
});

export function MarkdownEditor({
  value,
  onChange,
  onSelectionChange,
  selection,
  ariaLabel = "Markdown note",
  autoFocus = false,
}: MarkdownEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const syncingRef = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;

  useEffect(() => {
    if (!hostRef.current) return;
    const view = new EditorView({
      parent: hostRef.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          markdown(),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ "aria-label": ariaLabel }),
          editorTheme,
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !syncingRef.current) {
              onChangeRef.current(update.state.doc.toString());
            }
            if (update.docChanged || update.selectionSet) {
              const range = update.state.selection.main;
              onSelectionChangeRef.current?.(range.from, range.to);
            }
          }),
        ],
      }),
    });
    viewRef.current = view;
    if (autoFocus) view.focus();
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // The editor is intentionally created once per mount; external value
    // updates are synced in the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      const max = value.length;
      const anchor = selection ? Math.max(0, Math.min(selection.start, max)) : max;
      const head = selection ? Math.max(0, Math.min(selection.end, max)) : max;
      syncingRef.current = true;
      try {
        view.dispatch({
          changes: { from: 0, to: current.length, insert: value },
          selection: { anchor, head },
        });
      } finally {
        syncingRef.current = false;
      }
    }
  }, [value, selection]);

  return <div className="markdown-editor" ref={hostRef} />;
}
