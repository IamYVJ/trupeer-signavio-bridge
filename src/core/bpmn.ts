// BPMN 2.0 XML <-> Trupeer model.
//  - toBpmn(): generate valid BPMN 2.0 including the diagram part (BPMNDI) Signavio needs
//  - fromBpmn(): read BPMN exported by Signavio (or any tool) into the simple model

import { XMLParser } from 'fast-xml-parser';
import { layoutModel, sizeOf } from './layout';
import type { NodeType, PEdge, PNode, ProcessModel } from './types';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** XML ids must start with a letter or underscore and contain no spaces. */
const xid = (s: string) => (/^[A-Za-z_][\w.-]*$/.test(s) ? s : '_' + s.replace(/[^\w.-]/g, '_'));

const TAG: Record<NodeType, string> = {
  start: 'startEvent',
  end: 'endEvent',
  task: 'task',
  event: 'intermediateCatchEvent',
  xor: 'exclusiveGateway',
  and: 'parallelGateway',
};

export function toBpmn(m: ProcessModel): string {
  const L = layoutModel(m);
  const incoming = new Map<string, string[]>(), outgoing = new Map<string, string[]>();
  for (const e of m.edges) {
    (outgoing.get(e.from) ?? outgoing.set(e.from, []).get(e.from)!).push(e.id);
    (incoming.get(e.to) ?? incoming.set(e.to, []).get(e.to)!).push(e.id);
  }
  const pid = xid('Process_' + m.id);
  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push(
    '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" ' +
      'xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" ' +
      'xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" ' +
      'xmlns:di="http://www.omg.org/spec/DD/20100524/DI" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
      `id="${xid('Defs_' + m.id)}" targetNamespace="http://trupeer.ai/bpmn" ` +
      'exporter="Trupeer Process Bridge" exporterVersion="0.1">',
  );
  lines.push(`  <process id="${pid}" name="${esc(m.name)}" isExecutable="false">`);
  if (m.doc) lines.push(`    <documentation>${esc(m.doc)}</documentation>`);
  for (const n of m.nodes) {
    const nm = n.name ? ` name="${esc(n.name)}"` : '';
    const inner: string[] = [];
    if (n.doc) inner.push(`<documentation>${esc(n.doc)}</documentation>`);
    (incoming.get(n.id) ?? []).forEach(e => inner.push(`<incoming>${xid(e)}</incoming>`));
    (outgoing.get(n.id) ?? []).forEach(e => inner.push(`<outgoing>${xid(e)}</outgoing>`));
    lines.push(`    <${TAG[n.type]} id="${xid(n.id)}"${nm}>${inner.join('')}</${TAG[n.type]}>`);
  }
  for (const e of m.edges) {
    const nm = e.label ? ` name="${esc(e.label)}"` : '';
    lines.push(`    <sequenceFlow id="${xid(e.id)}" sourceRef="${xid(e.from)}" targetRef="${xid(e.to)}"${nm} />`);
  }
  lines.push('  </process>');
  lines.push(`  <bpmndi:BPMNDiagram id="Diagram_${pid}">`);
  lines.push(`    <bpmndi:BPMNPlane id="Plane_${pid}" bpmnElement="${pid}">`);
  for (const n of m.nodes) {
    const b = L.boxes[n.id];
    const marker = n.type === 'xor' ? ' isMarkerVisible="true"' : '';
    lines.push(
      `      <bpmndi:BPMNShape id="${xid(n.id)}_di" bpmnElement="${xid(n.id)}"${marker}>` +
        `<dc:Bounds x="${Math.round(b.x)}" y="${Math.round(b.y)}" width="${b.w}" height="${b.h}" /></bpmndi:BPMNShape>`,
    );
  }
  for (const e of m.edges) {
    const pts = L.edges[e.id];
    if (!pts) continue;
    lines.push(
      `      <bpmndi:BPMNEdge id="${xid(e.id)}_di" bpmnElement="${xid(e.id)}">` +
        pts.map(p => `<di:waypoint x="${Math.round(p.x)}" y="${Math.round(p.y)}" />`).join('') +
        '</bpmndi:BPMNEdge>',
    );
  }
  lines.push('    </bpmndi:BPMNPlane>', '  </bpmndi:BPMNDiagram>', '</definitions>');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------

const asArr = <T,>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const decode = (s: string) =>
  s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d));
const clean = (s: unknown) => decode(String(s ?? '')).replace(/\s+/g, ' ').trim();

const KIND: Record<string, NodeType> = {
  startEvent: 'start',
  endEvent: 'end',
  intermediateCatchEvent: 'event',
  intermediateThrowEvent: 'event',
  boundaryEvent: 'event',
  task: 'task',
  userTask: 'task',
  serviceTask: 'task',
  manualTask: 'task',
  scriptTask: 'task',
  sendTask: 'task',
  receiveTask: 'task',
  businessRuleTask: 'task',
  callActivity: 'task',
  subProcess: 'task',
  exclusiveGateway: 'xor',
  eventBasedGateway: 'xor',
  inclusiveGateway: 'xor', // simplified: treated as a decision
  complexGateway: 'xor',
  parallelGateway: 'and',
};

/** Read BPMN 2.0 XML (as exported by Signavio) into the simple Trupeer model. */
export function fromBpmn(xml: string, fallbackName = 'Imported process'): ProcessModel {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    removeNSPrefix: true,
    parseTagValue: false,
    parseAttributeValue: false,
  });
  const root = parser.parse(xml)?.definitions;
  if (!root) throw new Error('Not a BPMN 2.0 file: no <definitions> element found.');
  const processes = asArr<any>(root.process);
  if (!processes.length) throw new Error('This BPMN file contains no <process>.');

  const nodes: PNode[] = [];
  const edges: PEdge[] = [];
  const seen = new Set<string>();
  const docOf = (el: any) => clean(asArr<any>(el.documentation).map(d => (typeof d === 'string' ? d : d['#text'] ?? '')).join(' '));

  for (const p of processes) {
    // lanes: which lane does each node sit in?
    const laneOf = new Map<string, string>();
    for (const ls of asArr<any>(p.laneSet))
      for (const lane of asArr<any>(ls.lane))
        for (const ref of asArr<any>(lane.flowNodeRef)) laneOf.set(typeof ref === 'string' ? ref : ref['#text'], clean(lane['@_name']));

    for (const [tag, type] of Object.entries(KIND)) {
      for (const el of asArr<any>(p[tag])) {
        const id = el['@_id'];
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const doc = docOf(el);
        nodes.push({ id, type, name: clean(el['@_name']), lane: laneOf.get(id), ...(doc ? { doc } : {}) });
        if (tag === 'boundaryEvent' && el['@_attachedToRef'])
          edges.push({ id: `bnd_${id}`, from: el['@_attachedToRef'], to: id }); // keeps the exception path connected
      }
    }
    for (const el of asArr<any>(p.sequenceFlow)) {
      if (!el['@_id']) continue;
      edges.push({ id: el['@_id'], from: el['@_sourceRef'], to: el['@_targetRef'], ...(clean(el['@_name']) ? { label: clean(el['@_name']) } : {}) });
    }
  }
  const ids = new Set(nodes.map(n => n.id));
  const good = edges.filter(e => ids.has(e.from) && ids.has(e.to));
  const first = processes[0];
  return {
    id: String(first['@_id'] ?? 'imported'),
    name: clean(first['@_name']) || clean(root['@_name']) || fallbackName,
    nodes,
    edges: good,
    sourceXml: xml,
  };
}

export { sizeOf };
