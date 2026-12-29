import { NODE_HEIGHT, NODE_WIDTH } from "./canvasPhysics";
import type { Point } from "../types";

export interface ViewRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewTransform extends Point {
  k: number;
}

export function visibleViewportRect(width: number, height: number, panelInset: number): ViewRect {
  const inset = Math.max(0, Math.min(panelInset, Math.max(0, width - 1)));
  return { x: 0, y: 0, width: Math.max(1, width - inset), height };
}

export function ensureNodeVisible(
  point: Point,
  transform: ViewTransform,
  rect: ViewRect,
  padding = 32,
  nodeWidth = NODE_WIDTH,
  nodeHeight = NODE_HEIGHT,
): ViewTransform {
  const scaledWidth = nodeWidth * transform.k;
  const scaledHeight = nodeHeight * transform.k;
  const screenX = point.x * transform.k + transform.x;
  const screenY = point.y * transform.k + transform.y;

  const minX = rect.x + padding + scaledWidth / 2;
  const maxX = rect.x + rect.width - padding - scaledWidth / 2;
  const minY = rect.y + padding + scaledHeight / 2;
  const maxY = rect.y + rect.height - padding - scaledHeight / 2;

  let dx = 0;
  let dy = 0;
  if (minX > maxX) {
    dx = rect.x + rect.width / 2 - screenX;
  } else if (screenX < minX) {
    dx = minX - screenX;
  } else if (screenX > maxX) {
    dx = maxX - screenX;
  }
  if (minY > maxY) {
    dy = rect.y + rect.height / 2 - screenY;
  } else if (screenY < minY) {
    dy = minY - screenY;
  } else if (screenY > maxY) {
    dy = maxY - screenY;
  }
  if (dx === 0 && dy === 0) return transform;
  return { ...transform, x: transform.x + dx, y: transform.y + dy };
}
