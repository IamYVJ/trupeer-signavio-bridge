import { useEffect, useMemo, useState } from 'react';
import { toBpmn } from '../core/bpmn';
import { sopToModel } from '../core/sop';
import { sampleSopText } from '../sample/p2p';
import { sampleTranscript, sampleTranscriptSop } from '../sample/transcript';
import { BpmnView } from './BpmnView';
import { download, slug } from './util';
import type { Shared } from './App';

export function GeneratePanel({ s }: { s: Shared }) {
  const [text, setText] = useState(sampleSopText);
  const [name, setName] = useState('Procure-to-Pay – Europe (from SOP)');
  const [busy, setBusy] = useState(false);
  const [transcript, setTranscript] = useState(sampleTranscript);
  const [aiOn, setAiOn] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState('');

  useEffect(() => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 2500);
    fetch('/api/ai/status', { signal: ctl.signal })
      .then(r => r.json()).then(j => setAiOn(Boolean(j.available))).catch(() => setAiOn(false))
      .finally(() => clearTimeout(t));
    return () => { clearTimeout(t); ctl.abort(); };
  }, []);

  const extract = async () => {
    setAiBusy(true);
    try {
      const r = await fetch('/api/ai/sop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ transcript }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'AI request failed');
      setText(j.sop);
      setName('Process from transcript');
      setAiNote(`Steps written by ${j.model}. Check them below, then edit if needed.`);
    } catch (e: any) { s.notify(e.message, 'err'); }
    finally { setAiBusy(false); }
  };
  const loadSample = () => {
    setText(sampleTranscriptSop);
    setName('Process from transcript');
    setAiNote('Pre-generated example output (no AI call was made). Connect an API key to run it on any transcript.');
  };

  const { model, xml } = useMemo(() => {
    const m = sopToModel(text, name, 'gen');
    return { model: m, xml: toBpmn(m) };
  }, [text, name]);

  const push = async () => {
    setBusy(true);
    try {
      await s.client.importBpmn(xml, name);
      s.notify(`Sent "${name}" to Signavio.`);
    } catch (e: any) { s.notify(e.message, 'err'); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid two">
      <section className="card" style={{ gridColumn: '1 / -1' }}>
        <h2>1 · Transcript → steps (AI)</h2>
        <p className="hint">
          Paste a free-form walkthrough, like a recording transcript. The AI turns it into clean steps, decisions and
          parallel work, which fill the box below. {aiOn ? 'AI is connected.' : 'AI is not connected here (add ANTHROPIC_API_KEY to .env and run the helper server).'}
        </p>
        <textarea value={transcript} onChange={e => setTranscript(e.target.value)} rows={7} spellCheck={false} aria-label="Transcript" />
        <div className="actions">
          <button disabled={!aiOn || aiBusy} onClick={extract}>{aiBusy ? 'Reading transcript…' : 'Extract steps with AI'}</button>
          <button className="ghost" onClick={loadSample}>Load example output</button>
        </div>
        {aiNote && <p className="hint">{aiNote}</p>}
      </section>

      <section className="card">
        <h2>2 · Process steps (SOP or transcript)</h2>
        <p className="hint">
          Trupeer already turns walkthroughs into SOPs. Paste steps here, one per line. Use
          {' '}<code>If … then … else …</code> for decisions and <code>In parallel: a; b</code> for parallel work.
        </p>
        <input value={name} onChange={e => setName(e.target.value)} aria-label="Process name" />
        <textarea value={text} onChange={e => setText(e.target.value)} rows={14} spellCheck={false} />
        <div className="actions">
          <button className="ghost" onClick={() => setText(sampleSopText)}>Reset example</button>
        </div>
      </section>

      <section className="card">
        <h2>3 · Generated BPMN 2.0</h2>
        <BpmnView xml={xml} height={340} />
        <div className="stats">
          <div><b>{model.nodes.filter(n => n.type === 'task').length}</b><span>steps</span></div>
          <div><b>{model.nodes.filter(n => n.type === 'xor' || n.type === 'and').length}</b><span>gateways</span></div>
          <div><b>{xml.length.toLocaleString()}</b><span>XML characters</span></div>
        </div>
        <p className="hint">Includes diagram coordinates (auto-layout), which Signavio requires on import.</p>
        <div className="actions">
          <button disabled={busy} onClick={push}>{busy ? 'Sending…' : 'Send to Signavio'}</button>
          <button className="ghost" onClick={() => download(`${slug(name)}.bpmn`, xml, 'application/xml')}>Download .bpmn</button>
          <button className="ghost" onClick={() => s.addVariant(name, model, 100)}>Add to analysis as variant</button>
        </div>
        <details>
          <summary>Show BPMN XML</summary>
          <pre className="xml">{xml}</pre>
        </details>
      </section>
    </div>
  );
}
