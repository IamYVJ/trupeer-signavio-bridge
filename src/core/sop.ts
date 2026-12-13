// SOP text -> process model.
// Trupeer already turns recordings/documents into step-by-step SOPs. This is the missing
// last mile: turn those steps into a BPMN-ready model.
//
// Plain-text format (one step per line, numbering optional):
//   Employee raises a purchase request
//   If amount is above 10000 then Procurement head approves else Manager approves
//   In parallel: Notify supplier; Reserve budget
//   If invoice does not match then Resolve discrepancy
// "If ... then ... [else ...]"   -> decision (XOR) with Yes / No branches that rejoin
// "In parallel: a; b; c"         -> parallel split and join (AND)

import type { PEdge, PNode, ProcessModel } from './types';

export function sopToModel(text: string, name = 'Process from SOP', id = 'sop'): ProcessModel {
  const nodes: PNode[] = [];
  const edges: PEdge[] = [];
  let n = 0, e = 0;
  const node = (type: PNode['type'], label: string): string => {
    const nid = `${id}_n${++n}`;
    nodes.push({ id: nid, type, name: label });
    return nid;
  };
  const edge = (from: string, to: string, label?: string) => {
    edges.push({ id: `${id}_f${++e}`, from, to, ...(label ? { label } : {}) });
  };

  let tail = node('start', 'Start');
  const lines = text
    .split(/\r?\n/)
    .filter(l => !/^\s*(```|#{1,6}\s|\*\*[^*]+\*\*:?\s*$|-{3,}\s*$)/.test(l)) // code fences, headings, bold-only titles, rules
    .map(l => l.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').replace(/\*\*|__|`/g, '').trim())
    .filter(Boolean);

  const cap = (s: string) => s.replace(/[.;]+$/, '').trim().replace(/^./, c => c.toUpperCase());

  for (const line of lines) {
    const par = line.match(/^(?:in\s+parallel|parallel)\s*:\s*(.+)$/i);
    const iff = line.match(/^if\s+(.+?)(?:\s*[:,]\s*|\s+then\s+)(.+?)(?:\s+(?:else|otherwise)\s+(.+))?$/i);
    if (par) {
      const parts = par[1].split(';').map(s => s.trim()).filter(Boolean);
      const split = node('and', '');
      edge(tail, split);
      const join = node('and', '');
      for (const p of parts) {
        const t = node('task', cap(p));
        edge(split, t);
        edge(t, join);
      }
      tail = join;
    } else if (iff) {
      const cond = cap(iff[1].replace(/\?$/, '')) + '?';
      const gw = node('xor', cond);
      edge(tail, gw);
      const merge = node('xor', '');
      const yes = node('task', cap(iff[2]));
      edge(gw, yes, 'Yes');
      edge(yes, merge);
      if (iff[3]) {
        const no = node('task', cap(iff[3]));
        edge(gw, no, 'No');
        edge(no, merge);
      } else edge(gw, merge, 'No');
      tail = merge;
    } else {
      const t = node('task', cap(line));
      edge(tail, t);
      tail = t;
    }
  }
  const end = node('end', 'End');
  edge(tail, end);
  return { id, name, nodes, edges };
}
