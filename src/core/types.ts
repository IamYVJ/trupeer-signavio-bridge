// Trupeer's internal process model: deliberately small and simple.
// Everything (Signavio BPMN, SOP text, variants) is converted into this shape first.

export type NodeType = 'start' | 'task' | 'event' | 'xor' | 'and' | 'end'; // 'event' = intermediate / boundary event (not a step)

export interface PNode {
  id: string;
  type: NodeType;
  name: string;
  lane?: string;
  doc?: string; // free-text note, exported as BPMN <documentation>
}

export interface PEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
}

export interface ProcessModel {
  id: string;
  name: string;
  nodes: PNode[];
  edges: PEdge[];
  doc?: string;
  sourceXml?: string; // original BPMN when imported, so the diagram keeps the customer's own layout
}

/** A process variant = one model plus how often it happens in real life. */
export interface Variant {
  id: string;
  name: string; // e.g. "India – Mumbai shared services"
  cases: number; // how many cases followed this variant
  model: ProcessModel;
}
