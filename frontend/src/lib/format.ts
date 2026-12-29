export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function deriveTitle(seed: string): string {
  const firstLine = seed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstLine) return "Untitled idea";
  const cleaned = firstLine.replace(/^#+\s*/, "").replace(/[.!?…]+$/, "");
  if (cleaned.length <= 60) return cleaned || "Untitled idea";
  const words = cleaned.split(/\s+/);
  let result = "";
  for (const word of words) {
    if ((result + " " + word).trim().length > 60) break;
    result = (result + " " + word).trim();
  }
  return result || cleaned.slice(0, 60).trim();
}
