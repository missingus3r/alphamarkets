/**
 * The widget grid: `COLS` columns, rows of `rowHeight` px. Pure functions over boxes; the window only moves one box
 * and asks `settle` where everything else goes.
 */
export const COLS = 12;

export interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MIN_W = 2;
export const MIN_H = 2;

export function collides(a: Box, b: Box): boolean {
  return a.id !== b.id && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Keeps a box inside the columns and above its minimum size. */
export function clamp<T extends Box>(b: T, cols = COLS): T {
  const w = Math.max(MIN_W, Math.min(cols, Math.round(b.w)));
  const h = Math.max(MIN_H, Math.round(b.h));
  const x = Math.max(0, Math.min(cols - w, Math.round(b.x)));
  const y = Math.max(0, Math.round(b.y));
  return { ...b, x, y, w, h };
}

/**
 * Places every box without overlaps. `fixedId` (the one being dragged) keeps its spot; the others keep their
 * top-to-bottom order and slide down past whatever they hit. With `compact` they also rise into the holes above.
 */
export function settle<T extends Box>(boxes: T[], fixedId: string | null, compact: boolean, cols = COLS): T[] {
  const all = boxes.map((b) => clamp(b, cols));
  const fixed = all.find((b) => b.id === fixedId);
  const rest = all.filter((b) => b !== fixed).sort((a, b) => a.y - b.y || a.x - b.x);
  const placed: T[] = fixed ? [fixed] : [];
  for (const b of rest) {
    const it = { ...b };
    if (compact) {
      it.y = 0;
      while (placed.some((p) => collides(it, p))) it.y++;
    } else {
      while (placed.some((p) => collides(it, p))) it.y++;
    }
    placed.push(it);
  }
  // Same order as given, so the caller can match boxes by index too.
  const byId = new Map(placed.map((b) => [b.id, b]));
  return boxes.map((b) => byId.get(b.id)!);
}

/** The first spot (top to bottom, left to right) where a w×h box fits. */
export function findSpot(boxes: Box[], w: number, h: number, cols = COLS): { x: number; y: number } {
  w = Math.min(w, cols);
  for (let y = 0; ; y++) {
    for (let x = 0; x + w <= cols; x++) {
      const probe = { id: "\u0000probe", x, y, w, h };
      if (!boxes.some((b) => collides(probe, b))) return { x, y };
    }
  }
}

/** The lowest row any box reaches. */
export function bottom(boxes: Box[]): number {
  return boxes.reduce((m, b) => Math.max(m, b.y + b.h), 0);
}
