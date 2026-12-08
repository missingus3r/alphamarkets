/** Squarified treemap (Bruls, Huizing, van Wijk): areas proportional to the values, rectangles as square as possible. */

export interface Rect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function worst(row: number[], side: number): number {
  const s = row.reduce((a, b) => a + b, 0);
  const max = Math.max(...row);
  const min = Math.min(...row);
  return Math.max((side * side * max) / (s * s), (s * s) / (side * side * min));
}

export function squarify(items: { id: string; v: number }[], W: number, H: number): Rect[] {
  const list = items.filter((i) => i.v > 0 && Number.isFinite(i.v)).sort((a, b) => b.v - a.v);
  const total = list.reduce((a, b) => a + b.v, 0);
  if (!list.length || W <= 0 || H <= 0) return [];
  const scale = (W * H) / total;
  const areas = list.map((i) => i.v * scale);
  const out: Rect[] = [];
  let x = 0;
  let y = 0;
  let w = W;
  let h = H;
  let i = 0;
  while (i < areas.length) {
    const side = Math.min(w, h);
    const row = [areas[i]];
    let j = i + 1;
    while (j < areas.length && worst([...row, areas[j]], side) <= worst(row, side)) row.push(areas[j++]);
    const sum = row.reduce((a, b) => a + b, 0);
    if (w >= h) {
      // A column on the left.
      const cw = sum / h;
      let cy = y;
      row.forEach((a, k) => {
        const rh = a / cw;
        out.push({ id: list[i + k].id, x, y: cy, w: cw, h: rh });
        cy += rh;
      });
      x += cw;
      w -= cw;
    } else {
      // A row on top.
      const rh = sum / w;
      let cx = x;
      row.forEach((a, k) => {
        const rw = a / rh;
        out.push({ id: list[i + k].id, x: cx, y, w: rw, h: rh });
        cx += rw;
      });
      y += rh;
      h -= rh;
    }
    i = j;
  }
  return out;
}

/**
 * Values to sizes: the unknown ones take the median of the known (so they still show), and nothing gets under
 * `floor` of the total, so a coin worth 1/1000 of the biggest still has a tile you can click.
 */
export function weights(values: (number | null)[], floor = 0.006): { v: number; guessed: boolean }[] {
  const known = values.filter((v): v is number => v != null && v > 0).sort((a, b) => a - b);
  const median = known.length ? known[Math.floor(known.length / 2)] : 1;
  const raw = values.map((v) => (v != null && v > 0 ? { v, guessed: false } : { v: median, guessed: true }));
  const total = raw.reduce((a, b) => a + b.v, 0);
  return raw.map((r) => ({ ...r, v: Math.max(r.v, total * floor) }));
}

export interface HeatTile extends Rect {
  guessed: boolean;
}
export interface HeatGroup extends Rect {
  name: string;
  /** Whether a name strip fits on top. */
  titled: boolean;
}

/**
 * The heatmap: optionally one block per group (its area by how many symbols it has, so a group of small coins
 * still shows), and inside each block tiles by value. `soft` sizes by the square root of the value: the order
 * stays the same, but a coin worth 1/300 of the biggest still gets a readable tile.
 */
export function heatLayout(
  items: { id: string; group: string; value: number | null }[],
  W: number,
  H: number,
  opts: { grouped: boolean; soft: boolean; labelPx?: number },
): { tiles: HeatTile[]; groups: HeatGroup[] } {
  const label = opts.labelPx ?? 16;
  const byGroup = new Map<string, typeof items>();
  for (const it of items) {
    const g = opts.grouped ? it.group : "";
    byGroup.set(g, [...(byGroup.get(g) ?? []), it]);
  }
  const groupRects = squarify(
    [...byGroup].map(([g, l]) => ({ id: g, v: l.length })),
    W,
    H,
  );
  const tiles: HeatTile[] = [];
  const groups: HeatGroup[] = [];
  for (const gr of groupRects) {
    const list = byGroup.get(gr.id)!;
    const titled = opts.grouped && byGroup.size > 1 && gr.h > label * 3;
    if (opts.grouped && byGroup.size > 1) groups.push({ ...gr, name: gr.id, titled });
    const top = titled ? label : 0;
    const w = weights(
      list.map((x) => (x.value == null ? null : opts.soft ? Math.sqrt(x.value) : x.value)),
      opts.grouped ? 0.03 : 0.006,
    );
    const inner = squarify(
      list.map((x, i) => ({ id: x.id, v: w[i].v })),
      gr.w,
      gr.h - top,
    );
    for (const r of inner) {
      const i = list.findIndex((x) => x.id === r.id);
      tiles.push({ ...r, x: r.x + gr.x, y: r.y + gr.y + top, guessed: w[i].guessed });
    }
  }
  return { tiles, groups };
}
