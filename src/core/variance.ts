// Variance analysis: how do real-life variants differ from the designed process,
// and from each other? Then: what could be standardised?
//
// Everything here is plain, explainable maths (no black box):
//  * steps are matched across variants by name similarity (so "Manager approves requisition"
//    and "Approve requisition" count as the same step)
//  * each variant is turned into an ordered list of steps
//  * missing / extra / moved steps come from comparing the two lists (longest common subsequence)
//  * "coverage" of a step = share of all cases (not variants) that perform it
//  * steps that only happen behind a decision (rework loops, "skip if low value") are treated as
//    conditional: they count as present/missing but never as "out of order"

import { layoutModel } from './layout';
import type { ProcessModel, Variant } from './types';

// ---------- step matching ----------
const STOP = new Set(['a', 'an', 'the', 'to', 'of', 'for', 'via', 'by', 'in', 'on', 'and', 'with', 'is', 'are']);

function tokens(name: string): string[] {
  const s = name
    .toLowerCase()
    .replace(/purchase orders?/g, 'po')
    .replace(/[^a-z0-9 ]/g, ' ');
  return s
    .split(/\s+/)
    .filter(t => t && !STOP.has(t))
    .map(t => (t.length > 3 ? t.replace(/(ing|ed|es|s)$/, '') : t)) // crude stemming
    .map(t => t.replace(/e$/, '')) // approve/approves -> approv, invoice/invoices -> invoic
    .map(t => (t.startsWith('approv') ? 'approv' : t)); // approval ~ approve
}

function sameStep(a: string[], b: string[]): boolean {
  if (!a.length || !b.length) return false;
  const A = new Set(a), B = new Set(b);
  const inter = [...A].filter(t => B.has(t)).length;
  if (A.size === B.size && inter === A.size) return true; // identical word sets
  if (Math.min(A.size, B.size) < 2) return false; // single words must match exactly
  return inter / Math.min(A.size, B.size) >= 0.8; // one is (almost) contained in the other
}

export interface StepKey { canon: string; tokens: string[]; spellings: Set<string> }

/** Group step names from all models into canonical steps. */
export function matchSteps(models: ProcessModel[]): { keys: StepKey[]; canonOf: (name: string) => string } {
  const keys: StepKey[] = [];
  const cache = new Map<string, string>();
  const canonOf = (name: string): string => {
    const hit = cache.get(name);
    if (hit) return hit;
    const t = tokens(name);
    let k = keys.find(x => sameStep(x.tokens, t));
    if (!k) { k = { canon: name, tokens: t, spellings: new Set() }; keys.push(k); }
    k.spellings.add(name);
    cache.set(name, k.canon);
    return k.canon;
  };
  models.forEach(m => m.nodes.filter(n => n.type === 'task' && n.name).forEach(n => canonOf(n.name)));
  return { keys, canonOf };
}

// ---------- structure helpers ----------
/** Task ids that only happen sometimes: rework loops and "skip" detours behind a decision. */
export function conditionalIds(m: ProcessModel): Set<string> {
  const L = layoutModel(m);
  const fwd = m.edges.filter(e => !L.backEdges.has(e.id));
  const next = (id: string) => fwd.filter(e => e.from === id).map(e => e.to);
  const reach = (from: string): Set<string> => {
    const seen = new Set<string>();
    const st = [from];
    while (st.length) { const x = st.pop()!; if (seen.has(x)) continue; seen.add(x); next(x).forEach(y => st.push(y)); }
    return seen;
  };
  const isEnd = new Set(m.nodes.filter(n => n.type === 'end').map(n => n.id));
  const byId = new Map(m.nodes.map(n => [n.id, n]));
  const out = new Set<string>();
  for (const g of m.nodes.filter(n => n.type === 'xor')) {
    const branches = m.edges.filter(e => e.from === g.id);
    if (branches.length < 2) continue;
    for (const b of branches) {
      const t = byId.get(b.to);
      if (!t || t.type !== 'task') continue;
      const r = reach(t.id);
      const loops = ![...r].some(x => isEnd.has(x)); // never reaches the end: a rework loop
      const detour = branches.some(o => o.to !== t.id && r.has(o.to)); // rejoins another branch: can be skipped
      if (loops || detour) out.add(t.id);
    }
  }
  return out;
}

/** Ordered canonical steps of a model. Conditional steps are listed separately. */
export function stepLists(m: ProcessModel, canonOf: (s: string) => string) {
  const L = layoutModel(m);
  const cond = conditionalIds(m);
  const tasks = m.nodes.filter(n => n.type === 'task' && n.name);
  tasks.sort((a, b) => (L.layerOf[a.id] - L.layerOf[b.id]) || (L.yOf[a.id] - L.yOf[b.id]));
  const main: string[] = [];
  const conditional: string[] = [];
  for (const t of tasks) {
    const c = canonOf(t.name);
    if (cond.has(t.id)) { if (!conditional.includes(c) && !main.includes(c)) conditional.push(c); }
    else if (!main.includes(c)) main.push(c);
  }
  // full order: put each conditional step right after the nearest upstream step
  const full = [...main];
  const incoming = (id: string) => m.edges.filter(e => e.to === id && !L.backEdges.has(e.id)).map(e => e.from);
  const byId = new Map(m.nodes.map(n => [n.id, n]));
  for (const t of tasks.filter(t => cond.has(t.id))) {
    const c = canonOf(t.name);
    if (full.includes(c)) continue;
    let anchor: string | undefined;
    const seen = new Set<string>();
    let frontier = incoming(t.id);
    while (frontier.length && !anchor) {
      const nxt: string[] = [];
      for (const id of frontier) {
        if (seen.has(id)) continue;
        seen.add(id);
        const n = byId.get(id)!;
        if (n.type === 'task' && n.name && !cond.has(id)) { anchor = canonOf(n.name); break; }
        nxt.push(...incoming(id));
      }
      frontier = nxt;
    }
    let k = anchor ? full.indexOf(anchor) + 1 : 0;
    while (k < full.length && conditional.includes(full[k])) k++; // keep several detours in order
    full.splice(k, 0, c);
  }
  return { main, conditional, full };
}

function lcs(a: string[], b: string[]): string[] {
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  const out: string[] = [];
  for (let i = a.length, j = b.length; i > 0 && j > 0; ) {
    if (a[i - 1] === b[j - 1]) { out.unshift(a[i - 1]); i--; j--; }
    else if (dp[i - 1][j] >= dp[i][j - 1]) i--; else j--;
  }
  return out;
}

// ---------- comparison ----------
export interface StepSet { main: string[]; all: string[] }
export interface Comparison {
  missing: string[]; // in the reference, not in the variant
  extra: string[];   // in the variant, not in the reference
  moved: string[];   // in both, but in a different order
  fitness: number;   // how much of the reference is followed (0..1)
  precision: number; // how much of the variant is "by the book" (0..1)
  conformance: number; // harmonic mean of the two
}

export function compare(ref: StepSet, other: StepSet): Comparison {
  const common = lcs(ref.main, other.main);
  const inCommon = new Set(common);
  const missing = ref.all.filter(s => !other.all.includes(s));
  const extra = other.all.filter(s => !ref.all.includes(s));
  const moved = ref.main.filter(s => other.main.includes(s) && !inCommon.has(s));
  const matched = ref.all.filter(s => other.all.includes(s)).length - moved.length;
  const fitness = ref.all.length ? Math.max(0, matched) / ref.all.length : 1;
  const precision = other.all.length ? Math.max(0, matched) / other.all.length : 1;
  const conformance = fitness + precision ? (2 * fitness * precision) / (fitness + precision) : 0;
  return { missing, extra, moved, fitness, precision, conformance };
}

// ---------- full analysis ----------
export type StepKind = 'core' | 'optional' | 'local';

export interface StepRow {
  step: string;
  presence: Record<string, boolean>; // by variant id
  coverage: number;                  // share of all cases (0..1)
  position: number;                  // case-weighted average relative position 0..1 (for ordering)
  kind: StepKind;
  conditional: boolean;              // only happens behind a decision (rework / skip)
  inReference: boolean;
}
export interface VariantRow extends Comparison {
  id: string; name: string; cases: number; share: number;
  steps: string[]; // ordered main steps
  all: string[];   // incl. conditional steps, in process order
}
export interface Analysis {
  reference: ProcessModel;
  refSteps: string[];
  variants: VariantRow[];
  steps: StepRow[];
  similarity: number[][];   // between variants (0..1)
  mergeCandidates: { a: string; b: string; similarity: number }[];
  matches: { canon: string; spellings: string[] }[]; // transparency: what was treated as the same step
  thresholds: { core: number; optional: number };
  canonOf: (name: string) => string;
}

export function analyse(reference: ProcessModel, variants: Variant[], core = 0.6, optional = 0.25): Analysis {
  const { keys, canonOf } = matchSteps([reference, ...variants.map(v => v.model)]);
  const ref = stepLists(reference, canonOf);
  const lists = variants.map(v => stepLists(v.model, canonOf));
  const total = variants.reduce((s, v) => s + v.cases, 0) || 1;
  const set = (l: { main: string[]; full: string[] }): StepSet => ({ main: l.main, all: l.full });

  const rows: VariantRow[] = variants.map((v, i) => ({
    id: v.id, name: v.name, cases: v.cases, share: v.cases / total, steps: lists[i].main, all: lists[i].full,
    ...compare(set(ref), set(lists[i])),
  }));

  const allSteps = [...new Set([...ref.full, ...lists.flatMap(l => l.full)])];
  const condAnywhere = new Set([...ref.conditional, ...lists.flatMap(l => l.conditional)]);
  const steps: StepRow[] = allSteps.map(step => {
    const presence: Record<string, boolean> = {};
    let cov = 0, posSum = 0, w = 0;
    variants.forEach((v, i) => {
      const idx = lists[i].full.indexOf(step);
      presence[v.id] = idx >= 0;
      if (idx >= 0) {
        cov += v.cases;
        posSum += v.cases * (lists[i].full.length > 1 ? idx / (lists[i].full.length - 1) : 0);
        w += v.cases;
      }
    });
    const coverage = cov / total;
    const kind: StepKind = coverage >= core ? 'core' : coverage >= optional ? 'optional' : 'local';
    return {
      step, presence, coverage, conditional: condAnywhere.has(step), position: w ? posSum / w : 0.5, kind,
      inReference: ref.full.includes(step),
    };
  });
  steps.sort((a, b) => a.position - b.position || b.coverage - a.coverage);
  // fix neighbours by case-weighted majority: if most cases do B before A, B goes first
  const before = (x: string, y: string) => {
    let w = 0;
    variants.forEach((v, i) => {
      const ix = lists[i].full.indexOf(x), iy = lists[i].full.indexOf(y);
      if (ix >= 0 && iy >= 0) w += ix < iy ? v.cases : -v.cases;
    });
    const rx = ref.full.indexOf(x), ry = ref.full.indexOf(y);
    if (w === 0 && rx >= 0 && ry >= 0) w = rx < ry ? 1 : -1; // tie: follow the designed process
    return w;
  };
  for (let pass = 0, swapped = true; swapped && pass < Math.min(60, steps.length * steps.length); pass++) {
    swapped = false;
    for (let i = 0; i + 1 < steps.length; i++)
      if (before(steps[i].step, steps[i + 1].step) < 0) { [steps[i], steps[i + 1]] = [steps[i + 1], steps[i]]; swapped = true; }
  }

  const similarity = lists.map((a, i) => lists.map((b, j) => (i === j ? 1 : compare(set(a), set(b)).conformance)));
  const mergeCandidates: Analysis['mergeCandidates'] = [];
  for (let i = 0; i < lists.length; i++)
    for (let j = i + 1; j < lists.length; j++)
      if (similarity[i][j] >= 0.75) mergeCandidates.push({ a: variants[i].name, b: variants[j].name, similarity: similarity[i][j] });
  mergeCandidates.sort((x, y) => y.similarity - x.similarity);

  const matches = keys.filter(k => k.spellings.size > 1).map(k => ({ canon: k.canon, spellings: [...k.spellings] }));
  return { reference, refSteps: ref.full, variants: rows, steps, similarity, mergeCandidates, matches, thresholds: { core, optional }, canonOf };
}
