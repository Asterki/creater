import { useEffect, useRef, useState } from "react";
import { Check, Copy, X } from "lucide-react";

interface PackageDialogProps {
  path: string;
  text: string;
  onClose: () => void;
}

export function PackageDialog({ path, text, onClose }: PackageDialogProps) {
  const [copied, setCopied] = useState(false);
  const copyRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    copyRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function handleCopy() {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      document.body.removeChild(area);
    }
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <div className="dialog-scrim" role="presentation" onMouseDown={onClose}>
      <div
        className="dialog package-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="package-dialog-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="icon-button dialog-close" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
        <h2 id="package-dialog-title">Package compiled</h2>
        <div className="package-path-row">
          <span className="meta-label">Wrote</span>
          <code className="package-path">{path}</code>
        </div>
        <pre className="package-output" tabIndex={0}>
          {text}
        </pre>
        <div className="dialog-actions">
          <button className="button secondary" onClick={onClose}>
            Close
          </button>
          <button ref={copyRef} className="button primary" onClick={handleCopy}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? "Copied" : "Copy markdown"}
          </button>
        </div>
      </div>
    </div>
  );
}
