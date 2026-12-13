import { useMemo, useState } from 'react';
import { toBpmn } from '../core/bpmn';
import { eventLogCsv, standardise } from '../core/standardise';
import type { Analysis } from '../core/variance';
import { BpmnView } from './BpmnView';
import { download, pct, slug } from './util';
import type { Shared } from './App';

export function StandardPanel({ s, a }: { s: Shared; a: Analysis }) {
  const std = useMemo(() => standardise(a, s.variants), [a, s.variants]);
  const xml = useMemo(() => toBpmn(std.model), [std]);
  const [name, setName] = useState(std.model.name);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');

  const push = async () => {
    setBusy(true); setDone('');
    try {
      const final = toBpmn({ ...std.model, name });
      const r = await s.client.importBpmn(final, name);
      setDone(`Created "${r.name}" in ${r.folder}.`);
      s.notify(`Pushed "${name}" to Signavio.`);
    } catch (e: any) { s.notify(e.message, 'err'); }
    finally { setBusy(false); }
  };

  const report = () => {
    const L: string[] = [];
    L.push(`# Variance report: ${a.reference.name}`, '');
    L.push(`Variants analysed: ${a.variants.length} (${a.variants.reduce((x, v) => x + v.cases, 0)} cases)`, '');
    L.push('## Conformance to the designed process', '');
    a.variants.forEach(v => L.push(`- **${v.name}** (${pct(v.share)} of cases): ${pct(v.conformance)}. Missing: ${v.missing.join('; ') || 'none'}. Extra: ${v.extra.join('; ') || 'none'}. Out of order: ${v.moved.join('; ') || 'none'}.`));
    L.push('', '## Proposed standard', '');
    L.push(`Core steps: ${std.core.join(' → ')}`, '', `Optional steps: ${std.optional.join('; ') || 'none'}`, '', `Dropped (local) steps, review needed: ${std.dropped.join('; ') || 'none'}`, '');
    L.push('## What each variant would change', '');
    std.changes.forEach(c => L.push(`- **${c.variant}** (${pct(c.casesShare)} of cases): add ${c.add.join('; ') || '–'}; stop ${c.remove.join('; ') || '–'}; reorder ${c.move.join('; ') || '–'}.`));
    download(`${slug(a.reference.name)}-variance-report.md`, L.join('\n'), 'text/markdown');
  };

  if (!s.variants.length)
    return <section className="card"><div className="empty">There are no variants to standardise yet. Add some on tabs 1 and 2, or reset to the sample data.</div></section>;

  return (
    <div className="stack">
      <section className="card">
        <h2>Proposed standard process</h2>
        <BpmnView xml={xml} height={300} />
        <div className="stats">
          <div><b>{std.core.length}</b><span>core steps</span></div>
          <div><b>{std.optional.length}</b><span>optional</span></div>
          <div><b>{std.dropped.length}</b><span>local, dropped</span></div>
        </div>
        <p className="hint">
          Core steps (≥ {pct(a.thresholds.core)} of cases) are always in. Optional steps ({pct(a.thresholds.optional)}–{pct(a.thresholds.core)}) sit
          behind a "needed?" decision. Steps below that are dropped and listed for review. Change the sliders on the Variance tab to see it move.
        </p>
      </section>

      <div className="grid two">
      <section className="card">
        <h2>Push back to Signavio</h2>
        <label className="field">Name in Signavio
          <input value={name} onChange={e => setName(e.target.value)} />
        </label>
        <div className="actions">
          <button disabled={busy || !name.trim()} onClick={push}>{busy ? 'Pushing…' : 'Push standard to Signavio'}</button>
        </div>
        {done && <div className="note ok">{done} Open Signavio to see it{s.client.mode === 'mock' ? ' (on tab 1 in this demo)' : ''}.</div>}
        <div className="actions">
          <button className="ghost" onClick={() => download(`${slug(name)}.bpmn`, toBpmn({ ...std.model, name }), 'application/xml')}>Download BPMN</button>
          <button className="ghost" onClick={report}>Variance report (.md)</button>
          <button className="ghost" onClick={() => download('event-log.csv', eventLogCsv(a, s.variants), 'text/csv')}>Event log (.csv)</button>
        </div>
        <p className="hint">The event log (CSV) is the format Signavio Process Intelligence ingests. It is synthetic here, built from the variants.</p>

      </section>
      <section className="card">
        <h2>What each variant would have to change</h2>
        <table>
          <thead><tr><th>Variant</th><th>Cases</th><th>Add</th><th>Stop</th><th>Reorder</th></tr></thead>
          <tbody>
            {std.changes.map(c => (
              <tr key={c.variant}>
                <td><b>{c.variant}</b></td>
                <td>{pct(c.casesShare)}</td>
                <td>{c.add.join(', ') || '–'}</td>
                <td>{c.remove.join(', ') || '–'}</td>
                <td>{c.move.join(', ') || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      </div>
    </div>
  );
}
