// One interface, two implementations:
//   MockSignavio  – runs entirely in the browser (used by the public demo; stores in localStorage)
//   LiveSignavio  – talks to the small local server (server/index.mjs) which holds the login
// The rest of the app doesn't know which one it is using.

import { toBpmn } from '../core/bpmn';
import { referenceModel, sampleVariants } from '../sample/p2p';

export interface ModelRef {
  id: string;
  name: string;
  folder: string;
  revision?: string;
}

export interface SignavioClient {
  mode: 'mock' | 'live';
  label: string;
  listModels(): Promise<ModelRef[]>;
  exportBpmn(id: string): Promise<string>;
  importBpmn(xml: string, name: string, folder?: string): Promise<ModelRef>;
}

// ---------------------------------------------------------------- mock
const KEY = 'trupeer-mock-signavio-v1';
interface MockModel extends ModelRef { xml: string }

function seed(): MockModel[] {
  const mk = (id: string, name: string, xml: string): MockModel => ({ id, name, folder: 'Process Examples / Procure-to-Pay', xml });
  return [
    mk('mock-p2p-global', 'Procure-to-Pay (as designed)', toBpmn(referenceModel)),
    ...sampleVariants.map(v => mk(`mock-p2p-${v.id}`, `P2P – ${v.name}`, toBpmn({ ...v.model, name: `P2P – ${v.name}` }))),
  ];
}

export class MockSignavio implements SignavioClient {
  mode = 'mock' as const;
  label = 'Mock Signavio (in your browser)';
  private load(): MockModel[] {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw);
    } catch { /* ignore */ }
    const s = seed();
    this.save(s);
    return s;
  }
  private save(m: MockModel[]) {
    try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* private mode: keep going */ }
  }
  async listModels() { return this.load().map(({ xml: _x, ...ref }) => ref); }
  async exportBpmn(id: string) {
    const m = this.load().find(x => x.id === id);
    if (!m) throw new Error(`Model ${id} not found`);
    return m.xml;
  }
  async importBpmn(xml: string, name: string, folder = 'Process Examples / Imported from Trupeer') {
    // the real Signavio rejects BPMN without diagram info; the mock behaves the same way
    if (!/BPMNShape/.test(xml)) throw new Error('MissingBPMNDiPart: BPMN has no diagram (layout) information.');
    const all = this.load();
    const ref: MockModel = { id: 'mock-' + Date.now().toString(36), name, folder, xml, revision: '1' };
    all.push(ref);
    this.save(all);
    const { xml: _x, ...r } = ref;
    return r;
  }
  reset() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } }
}

// ---------------------------------------------------------------- live
export class LiveSignavio implements SignavioClient {
  mode = 'live' as const;
  label: string;
  constructor(label: string) { this.label = label; }
  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    const r = await fetch(path, init);
    const text = await r.text();
    if (!r.ok) {
      let msg = text;
      try { msg = JSON.parse(text).error ?? text; } catch { /* plain text */ }
      throw new Error(msg || `HTTP ${r.status}`);
    }
    return (text && r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) as T;
  }
  listModels() { return this.call<ModelRef[]>('/api/signavio/models'); }
  exportBpmn(id: string) { return this.call<string>(`/api/signavio/models/${encodeURIComponent(id)}/bpmn`); }
  importBpmn(xml: string, name: string, folder?: string) {
    return this.call<ModelRef>('/api/signavio/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ xml, name, folder }),
    });
  }
}

/** Use the live connection when the local server is running and logged in; otherwise the mock. */
export async function connect(): Promise<{ client: SignavioClient; liveError?: string; liveAvailable: boolean }> {
  try {
    const r = await fetch('/api/signavio/status', { signal: AbortSignal.timeout(2500) });
    const ct = r.headers.get('content-type') ?? '';
    if (r.ok && ct.includes('json')) {
      const s = await r.json();
      if (s.ok) return { client: new LiveSignavio(`Live Signavio (${s.base})`), liveAvailable: true };
      return { client: new MockSignavio(), liveAvailable: true, liveError: s.error };
    }
  } catch { /* no server: that's normal for the public demo */ }
  return { client: new MockSignavio(), liveAvailable: false };
}
