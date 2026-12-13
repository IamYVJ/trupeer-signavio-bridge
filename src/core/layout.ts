// Automatic left-to-right layout.
// Signavio refuses BPMN without diagram coordinates (error "MissingBPMNDiPart"),
// so every generated model needs shapes + edge waypoints. This file creates them.
//
// Method (classic layered drawing, kept small):
//  1. find "back edges" (loops) with a DFS, so cycles don't break the layering
//  2. layer = longest path from the start  -> x position
//  3. long edges get invisible dummy nodes so they don't cross boxes
//  4. y positions: repeatedly move each node toward the average of its neighbours,
//     then push apart overlaps with isotonic regression (keeps the picture tidy)

import type { PNode, ProcessModel } from './types';

export interface Pt { x: number; y: number }
export interface Box { x: number; y: number; w: number; h: number } // top-left based
export interface Layout {
  boxes: Record<string, Box>;
  edges: Record<string, Pt[]>;
  width: number;
  height: number;
  layerOf: Record<string, number>;
  yOf: Record<string, number>;
  backEdges: Set<string>;
}

const SIZE: Record<PNode['type'], { w: number; h: number }> = {
  start: { w: 36, h: 36 },
  end: { w: 36, h: 36 },
  event: { w: 36, h: 36 },
  xor: { w: 50, h: 50 },
  and: { w: 50, h: 50 },
  task: { w: 130, h: 74 },
};
const COL = 190; // horizontal distance between layers
const MARGIN = 50;

export function sizeOf(n: PNode) { return SIZE[n.type]; }

/** Least-squares positions that respect minimum gaps (pool-adjacent-violators). */
function spread(desired: number[], gaps: number[]): number[] {
  const off: number[] = [];
  let c = 0;
  gaps.forEach((g, i) => { c += i === 0 ? 0 : g; off[i] = c; });
  const z = desired.map((d, i) => d - off[i]);
  const blocks: { sum: number; n: number }[] = [];
  for (const v of z) {
    blocks.push({ sum: v, n: 1 });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1], a = blocks[blocks.length - 2];
      if (a.sum / a.n <= b.sum / b.n) break;
      blocks.splice(blocks.length - 2, 2, { sum: a.sum + b.sum, n: a.n + b.n });
    }
  }
  const out: number[] = [];
  let k = 0;
  for (const b of blocks) for (let i = 0; i < b.n; i++, k++) out.push(b.sum / b.n + off[k]);
  return out;
}

export function layoutModel(m: ProcessModel): Layout {
  const nodes = new Map(m.nodes.map(n => [n.id, n]));
  const edges = m.edges.filter(e => nodes.has(e.from) && nodes.has(e.to));
  const out = new Map<string, string[]>(); // node -> outgoing edge ids
  m.nodes.forEach(n => out.set(n.id, []));
  edges.forEach(e => out.get(e.from)!.push(e.id));
  const edgeById = new Map(edges.map(e => [e.id, e]));

  // 1. back edges
  const back = new Set<string>();
  const state = new Map<string, 0 | 1 | 2>();
  const dfs = (id: string) => {
    state.set(id, 1);
    for (const eid of out.get(id)!) {
      const e = edgeById.get(eid)!;
      const s = state.get(e.to) ?? 0;
      if (s === 1) back.add(eid);
      else if (s === 0) dfs(e.to);
    }
    state.set(id, 2);
  };
  const starts = m.nodes.filter(n => n.type === 'start').map(n => n.id);
  [...starts, ...m.nodes.map(n => n.id)].forEach(id => { if (!state.get(id)) dfs(id); });

  const fwd = edges.filter(e => !back.has(e.id));

  // 2. layers (longest path), nodes processed in topological order
  const indeg = new Map<string, number>(m.nodes.map(n => [n.id, 0]));
  fwd.forEach(e => indeg.set(e.to, indeg.get(e.to)! + 1));
  const layerOf: Record<string, number> = {};
  const queue = m.nodes.filter(n => indeg.get(n.id) === 0).map(n => n.id);
  queue.forEach(id => (layerOf[id] = 0));
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const eid of out.get(id)!) {
      if (back.has(eid)) continue;
      const e = edgeById.get(eid)!;
      layerOf[e.to] = Math.max(layerOf[e.to] ?? 0, layerOf[id] + 1);
      indeg.set(e.to, indeg.get(e.to)! - 1);
      if (indeg.get(e.to) === 0) queue.push(e.to);
    }
  }

  // 3. dummy nodes for edges that span more than one layer
  type LNode = { id: string; layer: number; h: number; real: boolean };
  const lnodes = new Map<string, LNode>();
  m.nodes.forEach(n => lnodes.set(n.id, { id: n.id, layer: layerOf[n.id] ?? 0, h: SIZE[n.type].h, real: true }));
  const chain = new Map<string, string[]>(); // edge id -> [from, dummy..., to]
  const preds = new Map<string, string[]>(), succs = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    (succs.get(a) ?? succs.set(a, []).get(a)!).push(b);
    (preds.get(b) ?? preds.set(b, []).get(b)!).push(a);
  };
  for (const e of fwd) {
    const a = layerOf[e.from] ?? 0, b = layerOf[e.to] ?? 0;
    const ids = [e.from];
    for (let l = a + 1; l < b; l++) {
      const did = `__d_${e.id}_${l}`;
      lnodes.set(did, { id: did, layer: l, h: 14, real: false });
      ids.push(did);
    }
    ids.push(e.to);
    chain.set(e.id, ids);
    for (let i = 0; i + 1 < ids.length; i++) link(ids[i], ids[i + 1]);
  }
  const maxLayer = Math.max(0, ...[...lnodes.values()].map(n => n.layer));
  const layers: string[][] = Array.from({ length: maxLayer + 1 }, () => []);
  // initial order: DFS discovery order keeps branches together
  const seen = new Set<string>();
  const place = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    layers[lnodes.get(id)!.layer].push(id);
    (succs.get(id) ?? []).forEach(place);
  };
  [...order, ...m.nodes.map(n => n.id)].forEach(place);

  // 4. y positions
  const y = new Map<string, number>();
  layers.forEach(l => l.forEach((id, i) => y.set(id, i * 110)));
  const gap = (a: string, b: string) => (lnodes.get(a)!.h + lnodes.get(b)!.h) / 2 + 36;
  const relax = (l: string[], useP: boolean, useS: boolean) => {
    if (!l.length) return;
    const desired = l.map(id => {
      const nb = [...(useP ? preds.get(id) ?? [] : []), ...(useS ? succs.get(id) ?? [] : [])];
      return nb.length ? nb.reduce((s, n) => s + y.get(n)!, 0) / nb.length : y.get(id)!;
    });
    // keep order stable by the desired value (barycentre ordering)
    const idx = l.map((_, i) => i).sort((a, b) => desired[a] - desired[b] || a - b);
    const sortedIds = idx.map(i => l[i]);
    const sortedDes = idx.map(i => desired[i]);
    const gaps = sortedIds.map((id, i) => (i === 0 ? 0 : gap(sortedIds[i - 1], id)));
    const res = spread(sortedDes, gaps);
    sortedIds.forEach((id, i) => y.set(id, res[i]));
    l.splice(0, l.length, ...sortedIds);
  };
  for (let it = 0; it < 8; it++) {
    for (let i = 1; i < layers.length; i++) relax(layers[i], true, it > 0);
    for (let i = layers.length - 2; i >= 0; i--) relax(layers[i], it > 0, true);
  }
  const real = [...lnodes.values()].filter(n => n.real);
  const minTop = Math.min(0, ...real.map(n => y.get(n.id)! - n.h / 2));
  const shift = MARGIN - minTop;

  // boxes
  const boxes: Record<string, Box> = {};
  const centre: Record<string, Pt> = {};
  for (const n of m.nodes) {
    const s = SIZE[n.type];
    const cx = MARGIN + (layerOf[n.id] ?? 0) * COL + 65;
    const cy = y.get(n.id)! + shift;
    centre[n.id] = { x: cx, y: cy };
    boxes[n.id] = { x: cx - s.w / 2, y: cy - s.h / 2, w: s.w, h: s.h };
  }
  const dummyPt = (id: string): Pt => ({ x: MARGIN + lnodes.get(id)!.layer * COL + 65, y: y.get(id)! + shift });

  const maxBottom = Math.max(...Object.values(boxes).map(b => b.y + b.h), MARGIN);
  const loopBase = maxBottom + 40;
  const loopSlot = new Map<string, number>();

  const wp: Record<string, Pt[]> = {};
  for (const e of edges) {
    const A = boxes[e.from], B = boxes[e.to];
    if (back.has(e.id)) {
      // loops go underneath everything and come back up into the target
      const k = loopSlot.size;
      loopSlot.set(e.id, k);
      const yy = loopBase + k * 22;
      wp[e.id] = [
        { x: A.x + A.w / 2, y: A.y + A.h },
        { x: A.x + A.w / 2, y: yy },
        { x: B.x + B.w / 2, y: yy },
        { x: B.x + B.w / 2, y: B.y + B.h },
      ];
      continue;
    }
    const ids = chain.get(e.id)!;
    const pts: Pt[] = [{ x: A.x + A.w, y: A.y + A.h / 2 }];
    for (let i = 1; i < ids.length - 1; i++) pts.push(dummyPt(ids[i]));
    pts.push({ x: B.x, y: B.y + B.h / 2 });
    // make every segment horizontal/vertical
    const poly: Pt[] = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const p = poly[poly.length - 1], q = pts[i];
      if (Math.abs(p.y - q.y) > 0.5) {
        const mx = i === pts.length - 1 ? q.x - 28 : (p.x + q.x) / 2;
        poly.push({ x: mx, y: p.y }, { x: mx, y: q.y });
      }
      poly.push(q);
    }
    wp[e.id] = poly;
  }

  const width = MARGIN * 2 + (maxLayer + 1) * COL;
  const height = loopBase + loopSlot.size * 22 + MARGIN;
  const yOf: Record<string, number> = {};
  m.nodes.forEach(n => (yOf[n.id] = centre[n.id].y));
  return { boxes, edges: wp, width, height, layerOf, yOf, backEdges: back };
}
