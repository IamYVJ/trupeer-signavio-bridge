import { describe, expect, it } from 'vitest';
import { toBpmn, fromBpmn } from './bpmn';
import { layoutModel } from './layout';
import { sopToModel } from './sop';
import { analyse } from './variance';
import { standardise, eventLogCsv } from './standardise';
import { referenceModel, sampleVariants } from '../sample/p2p';

describe('BPMN round trip', () => {
  it('generates XML with diagram info and reads it back unchanged', () => {
    const xml = toBpmn(referenceModel);
    expect(xml).toContain('bpmndi:BPMNShape');
    expect(xml).toContain('bpmndi:BPMNEdge');
    const back = fromBpmn(xml);
    expect(back.nodes.length).toBe(referenceModel.nodes.length);
    expect(back.edges.length).toBe(referenceModel.edges.length);
    expect(back.nodes.find(n => n.id === 't7')?.name).toBe('Three-way match');
  });
  it('reads Signavio-style prefixed BPMN', () => {
    const xml = `<?xml version="1.0"?><bpmn2:definitions xmlns:bpmn2="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d"><bpmn2:process id="p" name="Demo"><bpmn2:laneSet><bpmn2:lane name="Buyer"><bpmn2:flowNodeRef>a</bpmn2:flowNodeRef></bpmn2:lane></bpmn2:laneSet><bpmn2:startEvent id="s"/><bpmn2:userTask id="a" name="Do&#10;thing"/><bpmn2:endEvent id="e"/><bpmn2:sequenceFlow id="f1" sourceRef="s" targetRef="a"/><bpmn2:sequenceFlow id="f2" sourceRef="a" targetRef="e"/></bpmn2:process></bpmn2:definitions>`;
    const m = fromBpmn(xml);
    expect(m.name).toBe('Demo');
    expect(m.nodes.map(n => n.type).sort()).toEqual(['end', 'start', 'task']);
    expect(m.nodes.find(n => n.id === 'a')?.name).toBe('Do thing');
    expect(m.nodes.find(n => n.id === 'a')?.lane).toBe('Buyer');
  });
});

describe('layout', () => {
  it('never overlaps boxes, loops go underneath', () => {
    for (const m of [referenceModel, ...sampleVariants.map(v => v.model)]) {
      const L = layoutModel(m);
      const b = Object.values(L.boxes);
      for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
        const o = b[i].x < b[j].x + b[j].w && b[j].x < b[i].x + b[i].w && b[i].y < b[j].y + b[j].h && b[j].y < b[i].y + b[i].h;
        expect(o, m.name).toBe(false);
      }
    }
    expect(layoutModel(referenceModel).backEdges.has('f11')).toBe(true);
  });
});

describe('SOP', () => {
  it('turns if/else and parallel lines into gateways', () => {
    const m = sopToModel('A\nIf ok then B else C\nIn parallel: D; E\nF');
    expect(m.nodes.filter(n => n.type === 'xor').length).toBe(2);
    expect(m.nodes.filter(n => n.type === 'and').length).toBe(2);
    expect(m.nodes.filter(n => n.type === 'task').map(n => n.name)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
  });
});

describe('variance', () => {
  const a = analyse(referenceModel, sampleVariants);
  const row = (id: string) => a.variants.find(v => v.id === id)!;
  it('finds the planted differences', () => {
    expect(row('india').extra).toContain('Check budget availability');
    expect(row('us').missing).toContain('Approve requisition');
    expect(row('eu').moved.length).toBeGreaterThan(0);
    expect(row('latam').missing).toContain('Three-way match');
    expect(row('latam').conformance).toBeLessThan(row('india').conformance);
  });
  it('treats reworded steps as the same step but keeps real differences apart', () => {
    const names = a.steps.map(s => s.step);
    expect(names.filter(n => /approve req/i.test(n)).length).toBe(1);
    expect(names.some(n => /signs off/i.test(n))).toBe(true);
  });
  it('builds a standard and an event log', () => {
    const s = standardise(a, sampleVariants);
    expect(s.core.length).toBeGreaterThan(3);
    const again = fromBpmn(toBpmn(s.model));
    expect(again.nodes.length).toBe(s.model.nodes.length);
    expect(eventLogCsv(a, sampleVariants).split('\n').length).toBeGreaterThan(100);
  });
});

describe('edge cases (found while reviewing)', () => {
  it('keeps intermediate and boundary events out of the step list but keeps the flow connected', () => {
    const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d"><process id="p" name="X">
      <startEvent id="s"/><task id="a" name="Do it"/><intermediateCatchEvent id="w" name="Wait for reply"/>
      <task id="b" name="Handle problem"/><boundaryEvent id="bd" name="Problem" attachedToRef="a"/><endEvent id="e"/>
      <sequenceFlow id="f1" sourceRef="s" targetRef="a"/><sequenceFlow id="f2" sourceRef="a" targetRef="w"/>
      <sequenceFlow id="f3" sourceRef="w" targetRef="e"/><sequenceFlow id="f4" sourceRef="bd" targetRef="b"/><sequenceFlow id="f5" sourceRef="b" targetRef="e"/></process></definitions>`;
    const m = fromBpmn(xml);
    expect(m.nodes.filter(n => n.type === 'task').map(n => n.name)).toEqual(['Do it', 'Handle problem']);
    expect(m.nodes.filter(n => n.type === 'event').length).toBe(2);
    expect(m.edges.some(e => e.from === 'a' && e.to === 'bd')).toBe(true); // boundary hangs off its task
    const again = fromBpmn(toBpmn(m));
    expect(again.nodes.length).toBe(m.nodes.length);
  });
  it('lays out parallel branches without overlaps', () => {
    const m = sopToModel('A\nIn parallel: B; C; D; E\nIf ok then F else G\nIn parallel: H; I\nJ');
    const b = Object.values(layoutModel(m).boxes);
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++)
      expect(b[i].x < b[j].x + b[j].w && b[j].x < b[i].x + b[i].w && b[i].y < b[j].y + b[j].h && b[j].y < b[i].y + b[i].h).toBe(false);
  });
  it('handles a 300-step SOP quickly and an empty SOP', () => {
    const big = Array.from({ length: 300 }, (_, i) => (i % 7 === 3 ? `If case ${i} is special then Special step ${i} else Normal step ${i}` : `Step number ${i}`)).join('\n');
    const t0 = performance.now();
    const xml = toBpmn(sopToModel(big));
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(xml.length).toBeGreaterThan(10000);
    expect(fromBpmn(toBpmn(sopToModel(''))).nodes.length).toBe(2);
  });
  it('analyses and standardises with zero variants without crashing', () => {
    const a = analyse(referenceModel, []);
    expect(a.variants.length).toBe(0);
    expect(() => standardise(a, [])).not.toThrow();
  });
  it('escapes special characters in names', () => {
    const m = sopToModel('Pay "Acme & Sons" <urgent>');
    const back = fromBpmn(toBpmn(m));
    expect(back.nodes.find(n => n.type === 'task')?.name).toBe('Pay "Acme & Sons" <urgent>');
  });
  it('rejects non-BPMN input with a clear message', () => {
    expect(() => fromBpmn('<html><body>nope</body></html>')).toThrow(/BPMN/);
    expect(() => fromBpmn('')).toThrow();
  });
});

describe('transcript sample', () => {
  it('example AI output parses into a connected BPMN with decisions and parallel work', async () => {
    const { sampleTranscriptSop } = await import('../sample/transcript');
    const m = sopToModel(sampleTranscriptSop, 'T', 't');
    expect(m.nodes.filter(n => n.type === 'task').length).toBeGreaterThanOrEqual(12);
    expect(m.nodes.some(n => n.type === 'and')).toBe(true);
    expect(m.nodes.filter(n => n.type === 'xor').length).toBeGreaterThanOrEqual(2);
    expect(fromBpmn(toBpmn(m), 'x').nodes.length).toBe(m.nodes.length);
  });
});

describe('messy AI output', () => {
  it('ignores markdown headings, fences and bold markers', () => {
    const m = sopToModel("**Steps**\n```\n- Raise **request**\n3) Pay invoice.\n```\n", 'T', 't');
    expect(m.nodes.filter(n => n.type === 'task').map(n => n.name)).toEqual(['Raise request', 'Pay invoice']);
  });
});
