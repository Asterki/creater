import {
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { NodeSummary, Point } from "../types";

interface CanvasMinimapProps {
  nodes: NodeSummary[];
  positions: Record<string, Point>;
  transform: { x: number; y: number; k: number };
  viewport: { width: number; height: number };
  onPanTo: (point: Point) => void;
}

const MAP_WIDTH = 180;
const MAP_HEIGHT = 120;
const PADDING = 200;
const KEYBOARD_PAN_FRACTIONS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const KEYBOARD_PAN_STEP = 0.1;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function CanvasMinimap({
  nodes,
  positions,
  transform,
  viewport,
  onPanTo,
}: CanvasMinimapProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const points = nodes
    .map((node) => ({ node, point: positions[node.id] }))
    .filter(
      (entry): entry is { node: NodeSummary; point: Point } =>
        Boolean(entry.point) &&
        Number.isFinite(entry.point.x) &&
        Number.isFinite(entry.point.y),
    )
    .slice();

  if (points.length < 2) return null;

  const minX = Math.min(...points.map(({ point }) => point.x)) - PADDING;
  const maxX = Math.max(...points.map(({ point }) => point.x)) + PADDING;
  const minY = Math.min(...points.map(({ point }) => point.y)) - PADDING;
  const maxY = Math.max(...points.map(({ point }) => point.y)) + PADDING;
  const boundsWidth = Math.max(1, maxX - minX);
  const boundsHeight = Math.max(1, maxY - minY);

  const toMapX = (x: number) => ((x - minX) / boundsWidth) * MAP_WIDTH;
  const toMapY = (y: number) => ((y - minY) / boundsHeight) * MAP_HEIGHT;

  const pointerToWorld = (event: ReactPointerEvent<SVGSVGElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect();
    const width = rect.width > 0 ? rect.width : MAP_WIDTH;
    const height = rect.height > 0 ? rect.height : MAP_HEIGHT;
    const mapX = clamp((event.clientX - rect.left) / width, 0, 1) * MAP_WIDTH;
    const mapY = clamp((event.clientY - rect.top) / height, 0, 1) * MAP_HEIGHT;
    return {
      x: minX + (mapX / MAP_WIDTH) * boundsWidth,
      y: minY + (mapY / MAP_HEIGHT) * boundsHeight,
    };
  };

  const panFromPointer = (event: ReactPointerEvent<SVGSVGElement>) => {
    const world = pointerToWorld(event);
    if (Number.isFinite(world.x) && Number.isFinite(world.y)) onPanTo(world);
  };

  const handlePointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    draggingRef.current = true;
    if (typeof event.currentTarget.setPointerCapture === "function") {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic pointer events in tests have no active pointer to capture.
      }
    }
    panFromPointer(event);
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    event.stopPropagation();
    if (!draggingRef.current) return;
    panFromPointer(event);
  };

  const handlePointerEnd = (event: ReactPointerEvent<SVGSVGElement>) => {
    event.stopPropagation();
    draggingRef.current = false;
    if (
      typeof event.currentTarget.releasePointerCapture === "function" &&
      event.currentTarget.hasPointerCapture(event.pointerId)
    ) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const zoom = Number.isFinite(transform.k) && transform.k > 0 ? transform.k : 1;
  const worldLeft = (0 - transform.x) / zoom;
  const worldTop = (0 - transform.y) / zoom;
  const viewportWidth = Math.max(0, viewport.width) / zoom;
  const viewportHeight = Math.max(0, viewport.height) / zoom;

  const handleKeyDown = (event: ReactKeyboardEvent<SVGSVGElement>) => {
    const direction = KEYBOARD_PAN_FRACTIONS[event.key];
    if (!direction && event.key !== "Enter") return;
    event.preventDefault();
    event.stopPropagation();
    if (direction) {
      const centerX = worldLeft + viewportWidth / 2;
      const centerY = worldTop + viewportHeight / 2;
      onPanTo({
        x: centerX + direction[0] * boundsWidth * KEYBOARD_PAN_STEP,
        y: centerY + direction[1] * boundsHeight * KEYBOARD_PAN_STEP,
      });
    } else {
      onPanTo({ x: minX + boundsWidth / 2, y: minY + boundsHeight / 2 });
    }
  };

  return (
    <svg
      ref={svgRef}
      className="canvas-minimap"
      viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="Map minimap"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onClick={(event) => event.stopPropagation()}
    >
      <rect
        className="minimap-viewport"
        x={toMapX(worldLeft)}
        y={toMapY(worldTop)}
        width={(viewportWidth / boundsWidth) * MAP_WIDTH}
        height={(viewportHeight / boundsHeight) * MAP_HEIGHT}
      />
      {points.map(({ node, point }) => {
        const isCenter = node.parent === null && node.type === "idea";
        const size = isCenter ? 8 : 5;
        return (
          <rect
            key={node.id}
            className={`minimap-node${isCenter ? " is-center" : ""}`}
            x={toMapX(point.x) - size / 2}
            y={toMapY(point.y) - size / 2}
            width={size}
            height={size}
            rx={1.5}
          />
        );
      })}
    </svg>
  );
}
