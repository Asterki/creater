import type { Point } from "../types";

export const NODE_WIDTH = 220;
export const NODE_HEIGHT = 112;
export const NODE_GAP = 16;

export function resolveOverlaps(
  positions: Record<string, Point>,
  fixedId: string | null,
  iterations = 4,
): Record<string, Point> {
  const next: Record<string, Point> = { ...positions };
  const ids = Object.keys(next).sort();
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        const idA = ids[i];
        const idB = ids[j];
        const a = next[idA];
        const b = next[idB];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) {
          dx = 1;
          dy = 0;
        }
        const overlapX = NODE_WIDTH + NODE_GAP - Math.abs(dx);
        const overlapY = NODE_HEIGHT + NODE_GAP - Math.abs(dy);
        if (overlapX <= 0 || overlapY <= 0) continue;
        const scaleX = Math.abs(dx) < 1e-6 ? 0 : (NODE_WIDTH + NODE_GAP) / Math.abs(dx);
        const scaleY = Math.abs(dy) < 1e-6 ? 0 : (NODE_HEIGHT + NODE_GAP) / Math.abs(dy);
        const factor = Math.max(scaleX, scaleY);
        const shiftX = dx * factor - dx;
        const shiftY = dy * factor - dy;
        const aFixed = fixedId === idA;
        const bFixed = fixedId === idB;
        if (aFixed) {
          next[idB] = { x: b.x + shiftX, y: b.y + shiftY };
        } else if (bFixed) {
          next[idA] = { x: a.x - shiftX, y: a.y - shiftY };
        } else {
          next[idA] = { x: a.x - shiftX / 2, y: a.y - shiftY / 2 };
          next[idB] = { x: b.x + shiftX / 2, y: b.y + shiftY / 2 };
        }
      }
    }
  }
  return next;
}
