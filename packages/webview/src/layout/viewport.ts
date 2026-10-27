import type { LayoutNode } from './layout-engine';

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface ViewportState {
  x: number;
  y: number;
  zoom: number;
}

/**
 * Compute the bounding box of a collection of laid-out nodes.
 */
export function getNodesBounds(nodes: LayoutNode[]): BoundingBox {
  if (nodes.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + n.width > maxX) maxX = n.x + n.width;
    if (n.y + n.height > maxY) maxY = n.y + n.height;
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

/**
 * Compute the zoom required to fit the bounding box within the viewport dimensions.
 * @param viewport Width and height of the canvas viewport.
 * @param bounds Bounding box of the nodes.
 * @param paddingRatio Padding on each side as a fraction of viewport size (default: 0.15).
 */
export function computeFitZoom(
  viewport: ViewportSize,
  bounds: BoundingBox,
  paddingRatio = 0.15,
): number {
  if (
    bounds.width <= 0 ||
    bounds.height <= 0 ||
    viewport.width <= 0 ||
    viewport.height <= 0
  ) {
    return 1;
  }
  const usableWidth = viewport.width * (1 - 2 * paddingRatio);
  const usableHeight = viewport.height * (1 - 2 * paddingRatio);

  const zoomX = usableWidth / bounds.width;
  const zoomY = usableHeight / bounds.height;
  return Math.min(zoomX, zoomY);
}

/**
 * Refit on open rule: zoom = min(currentZoom, fitZoom).
 * It may only ever zoom OUT (decrease zoom), never in.
 */
export function computeRefitZoom(currentZoom: number, fitZoom: number): number {
  return Math.min(currentZoom, fitZoom);
}

/**
 * Compute the centered viewport (x, y, zoom) for the NEW state after layout.
 */
export function computeRefitViewport(
  currentZoom: number,
  viewport: ViewportSize,
  newNodes: LayoutNode[],
  paddingRatio = 0.15,
): ViewportState {
  const bounds = getNodesBounds(newNodes);
  const fitZoom = computeFitZoom(viewport, bounds, paddingRatio);
  const nextZoom = computeRefitZoom(currentZoom, fitZoom);

  // Center bounding box at nextZoom
  const centerX = bounds.minX + bounds.width / 2;
  const centerY = bounds.minY + bounds.height / 2;

  const x = viewport.width / 2 - centerX * nextZoom;
  const y = viewport.height / 2 - centerY * nextZoom;

  return { x, y, zoom: nextZoom };
}
