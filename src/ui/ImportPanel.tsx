import { useEffect, useMemo, useState } from 'react';
import { fromBpmn, toBpmn } from '../core/bpmn';
import type { ProcessModel, Variant } from '../core/types';
import { referenceModel, sampleVariants } from '../sample/p2p';
import type { ModelRef } from '../signavio/client';
import { BpmnView } from './BpmnView';
import type { Shared } from './App';

export function ImportPanel({ s }: { s: Shared }) {
  const [models, setModels] = useState<ModelRef[] | null>(null);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<ModelRef | null>(null);
  const [xml, setXml] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [cases, setCases] = useState(100);
  const [picked, setPicked] = useState<string[]>([]); // ids ticked for analysis; the first is the reference
  const [loadingSet, setLoadingSet] = useState(false);

  const refresh = () => {
    setModels(null); setErr('');
    s.client.listModels().then(setModels).catch(e => { setErr(e.message); setModels([]); });
  };
  useEffect(refresh, [s.client]);

  const parsed = useMemo((): { model: ProcessModel | null; error: string } => {
    if (!xml) return { model: null, error: '' };
    try {
      const m = fromBpmn(xml, sel?.name);
      return { model: sel && sel.id !== 'upload' ? { ...m, name: sel.name } : m, error: '' }; // use the Signavio model name, not the pool name
    } catch (e: any) { return { model: null, error: e.message }; }
  }, [xml, sel]);
  const model = parsed.model;

  const pick = async (m: ModelRef) => {
    setSel(m); setBusy(true); setErr(''); setXml('');
    try { setXml(await s.client.exportBpmn(m.id)); }
    catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const upload = async (f?: File) => {
    if (!f) return;
    setSel({ id: 'upload', name: f.name.replace(/\.[^.]+$/, ''), folder: 'Uploaded file' });
    setErr(''); setXml(await f.text());
  };

  const toggle = (id: string) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));

  /** Export every ticked model from Signavio and feed them into the variance analysis. */
  const loadSet = async () => {
    setLoadingSet(true);
    try {
      const refs = picked.map(id => models!.find(m => m.id === id)!).filter(Boolean);
      const loaded = await Promise.all(refs.map(async r => ({ ...fromBpmn(await s.client.exportBpmn(r.id), r.name), name: r.name })));
      const [ref, ...rest] = loaded;
      const vs: Variant[] = rest.map((m, i) => ({ id: `sig${i}_${Date.now().toString(36)}`, name: m.name, cases: 100, model: m }));
      s.setReference(ref);
      s.setVariants(vs);
      s.notify(`Loaded ${loaded.length} models from Signavio: "${ref.name}" is the reference, ${vs.length} are variants (100 cases each, editable).`);
      s.goto('variance');
    } catch (e: any) { s.notify(e.message, 'err'); }
    finally { setLoadingSet(false); }
  };

  /** Live mode only: put the fictional P2P sample set into the connected Signavio workspace. */
  const seedSamples = async () => {
    if (!window.confirm('This creates 5 sample models ("P2P – …") in your connected Signavio workspace. Continue?')) return;
    setLoadingSet(true);
    try {
      await s.client.importBpmn(toBpmn({ ...referenceModel, name: 'P2P – as designed' }), 'P2P – as designed');
      for (const v of sampleVariants) await s.client.importBpmn(toBpmn({ ...v.model, name: `P2P – ${v.name}` }), `P2P – ${v.name}`);
      s.notify('Created 5 sample P2P models in Signavio.');
      refresh();
    } catch (e: any) { s.notify(e.message, 'err'); }
    finally { setLoadingSet(false); }
  };

  const shown = (models ?? []).filter(m => (m.name + m.folder).toLowerCase().includes(q.toLowerCase()));
  const tasks = model?.nodes.filter(n => n.type === 'task') ?? [];
  const gates = model?.nodes.filter(n => n.type === 'xor' || n.type === 'and').length ?? 0;

  return (
    <div className="grid two">
      <section className="card">
        <h2>Process models in Signavio</h2>
        <p className="hint">
          {s.client.mode === 'mock' ? 'Simulated Signavio workspace with a Procure-to-Pay folder.' : 'Your Signavio workspace (BPMN 2.0 models).'}{' '}
          Click a name to export it as BPMN 2.0 and bring it into Trupeer. Tick several to analyse them together.
        </p>
        <div className="row">
          <input placeholder="Search models…" value={q} onChange={e => setQ(e.target.value)} />
          <button className="ghost" onClick={refresh}>Refresh</button>
        </div>
        <div className="list">
          {models === null && <div className="empty">Loading…</div>}
          {models && !shown.length && <div className="empty">No BPMN models found.</div>}
          {shown.map(m => (
            <div key={m.id} className={`item ${sel?.id === m.id ? 'on' : ''}`}>
              <input type="checkbox" aria-label={`Select ${m.name} for analysis`} checked={picked.includes(m.id)} onChange={() => toggle(m.id)} />
              <button onClick={() => pick(m)}>
                <b>{m.name || '(unnamed)'}</b>
                <small>{m.folder}</small>
              </button>
              {picked[0] === m.id && <span className="tag ref">reference</span>}
            </div>
          ))}
        </div>
        <div className="actions">
          <button disabled={picked.length < 2 || loadingSet} onClick={loadSet}>
            {loadingSet ? 'Loading…' : `Analyse ${picked.length || ''} ticked models →`}
          </button>
          {picked.length > 0 && <button className="link" onClick={() => setPicked([])}>Clear</button>}
        </div>
        <p className="hint">The first model you tick is the reference (the designed process). The others are compared with it.</p>
        <label className="file">
          Or open a BPMN file from your computer
          <input type="file" accept=".bpmn,.xml" onChange={e => upload(e.target.files?.[0])} />
        </label>
        {s.client.mode === 'mock' && (
          <button className="link" onClick={() => { (s.client as any).reset?.(); refresh(); setSel(null); setXml(''); setPicked([]); }}>
            Reset the mock workspace
          </button>
        )}
        {s.client.mode === 'live' && (
          <button className="link" disabled={loadingSet} onClick={seedSamples}>Add the 5 sample P2P models to my Signavio</button>
        )}
      </section>

      <section className="card">
        <h2>{sel ? sel.name : 'Trupeer process map'}</h2>
        {(err || parsed.error) && <div className="note err">{err || parsed.error}</div>}
        {busy && <div className="empty">Exporting BPMN from Signavio…</div>}
        {!sel && !busy && <div className="empty">Choose a model on the left. Trupeer reads its BPMN and builds a process map.</div>}
        {xml && model && (
          <>
            <BpmnView xml={xml} height={340} />
            <div className="stats">
              <div><b>{tasks.length}</b><span>steps</span></div>
              <div><b>{gates}</b><span>decisions / splits</span></div>
              <div><b>{model.edges.length}</b><span>flows</span></div>
            </div>
            <details>
              <summary>Steps as Trupeer sees them</summary>
              <ol className="steps">{tasks.map(t => <li key={t.id}>{t.name || '(unnamed step)'}{t.lane ? <em> · {t.lane}</em> : null}</li>)}</ol>
            </details>
            <div className="actions">
              <button onClick={() => { s.setReference(model); s.notify(`"${model.name}" is now the reference (designed) process.`); }}>
                Use as reference process
              </button>
              <span className="inline">
                <input type="number" min={1} value={cases} onChange={e => setCases(Math.max(1, +e.target.value || 1))} title="How many real cases followed this variant" />
                <button className="ghost" onClick={() => s.addVariant(model.name, model, cases)}>Add as variant ({cases} cases)</button>
              </span>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
