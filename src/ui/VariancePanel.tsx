import { useMemo, useState } from 'react';
import { toBpmn } from '../core/bpmn';
import type { Analysis } from '../core/variance';
import { BpmnView } from './BpmnView';
import { pct } from './util';
import type { Shared } from './App';

interface Props {
  s: Shared; a: Analysis; core: number; optional: number;
  setCore: (n: number) => void; setOptional: (n: number) => void;
}

export function VariancePanel({ s, a, core, optional, setCore, setOptional }: Props) {
  const [selId, setSelId] = useState<string>(a.variants[0]?.id ?? '');
  const row = a.variants.find(v => v.id === selId) ?? a.variants[0];
  const variant = s.variants.find(v => v.id === row?.id);

  const total = a.variants.reduce((x, v) => x + v.cases, 0);
  const avg = a.variants.reduce((x, v) => x + v.conformance * v.cases, 0) / (total || 1);
  const refXml = useMemo(() => a.reference.sourceXml ?? toBpmn(a.reference), [a.reference]);

  // colour the selected variant's diagram: extra steps orange, moved steps purple
  const { xml, marks } = useMemo(() => {
    if (!variant || !row) return { xml: '', marks: {} };
    const m: Record<string, string> = {};
    for (const n of variant.model.nodes) {
      if (n.type !== 'task') continue;
      const c = a.canonOf(n.name);
      if (row.extra.includes(c)) m[n.id] = 'hl-extra';
      else if (row.moved.includes(c)) m[n.id] = 'hl-moved';
    }
    return { xml: variant.model.sourceXml ?? toBpmn(variant.model), marks: m };
  }, [variant, row, a]);

  if (!row) return <section className="card"><div className="empty">No variants yet. Add some on the first two tabs.</div></section>;
  const pctColor = (x: number) => (x >= 0.85 ? 'good' : x >= 0.65 ? 'mid' : 'bad');

  return (
    <div className="stack">
      <section className="card">
        <h2>How closely does real life follow the designed process?</h2>
        <p className="hint">
          Reference: <b>{a.reference.name}</b> ({a.refSteps.length} steps). Each variant is compared with it step by step.
          Conformance combines "how much of the design is followed" and "how much of what they do is by the design".
        </p>
        <div className="stats big">
          <div><b>{a.variants.length}</b><span>variants</span></div>
          <div><b>{total.toLocaleString()}</b><span>cases analysed</span></div>
          <div><b>{pct(avg)}</b><span>average conformance (by cases)</span></div>
          <div><b>{a.mergeCandidates.length}</b><span>merge candidates</span></div>
        </div>
        {a.variants.every(v => v.fitness < 0.3) && (
          <div className="note warn">
            None of the variants share much with this reference ({a.variants.map(v => pct(v.fitness)).join(', ')} of its steps). Check that
            the reference and the variants are versions of the same process.
          </div>
        )}
        <table className="clickable">
          <thead>
            <tr><th>Variant</th><th>Cases</th><th>Conformance</th><th>Missing</th><th>Extra</th><th>Out of order</th></tr>
          </thead>
          <tbody>
            {a.variants.map(v => (
              <tr key={v.id} className={v.id === row.id ? 'on' : ''} onClick={() => setSelId(v.id)}>
                <td><b>{v.name}</b></td>
                <td>
                  <div className="bar"><i style={{ width: pct(v.share) }} /></div>
                  <small>{v.cases} · {pct(v.share)}</small>
                </td>
                <td><span className={`pill ${pctColor(v.conformance)}`}>{pct(v.conformance)}</span></td>
                <td>{v.missing.length}</td>
                <td>{v.extra.length}</td>
                <td>{v.moved.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint">Click a row to see what differs.</p>
      </section>

      <div className="grid two">
        <section className="card">
          <h2>{row.name}</h2>
          <BpmnView xml={xml} marks={marks} height={300} />
          <div className="legend">
            <span><i className="sw extra" /> extra step</span>
            <span><i className="sw moved" /> out of order</span>
          </div>
          <Chips title="Missing vs. design" items={row.missing} cls="miss" />
          <Chips title="Extra vs. design" items={row.extra} cls="extra" />
          <Chips title="Out of order" items={row.moved} cls="moved" />
          {!row.missing.length && !row.extra.length && !row.moved.length && <p className="hint">Matches the designed process.</p>}
          {s.variants.length > 1 && (
            <label className="inline">
              Cases for this variant
              <input
                type="number" min={1} value={row.cases}
                onChange={e => s.setVariants(s.variants.map(v => (v.id === row.id ? { ...v, cases: Math.max(1, +e.target.value) } : v)))}
              />
              <button className="link" onClick={() => { s.setVariants(s.variants.filter(v => v.id !== row.id)); setSelId(''); }}>Remove variant</button>
            </label>
          )}
        </section>
        <section className="card">
          <h2>Designed process (reference)</h2>
          <BpmnView xml={refXml} height={300} />
        </section>
      </div>

      <section className="card">
        <h2>Which steps are common? (what could be standardised)</h2>
        <div className="sliders">
          <label>Core = done in at least <b>{pct(core)}</b> of cases
            <input type="range" min={0.3} max={0.95} step={0.05} value={core} onChange={e => setCore(Math.max(+e.target.value, optional + 0.05))} />
          </label>
          <label>Optional = at least <b>{pct(optional)}</b>; below that = local
            <input type="range" min={0.05} max={0.5} step={0.05} value={optional} onChange={e => setOptional(Math.min(+e.target.value, core - 0.05))} />
          </label>
        </div>
        <table className="matrix">
          <thead>
            <tr>
              <th>Step</th>
              {a.variants.map(v => <th key={v.id} className="rot" title={v.name}>{v.name.split(' – ')[0]}</th>)}
              <th>Share of cases</th><th>Verdict</th>
            </tr>
          </thead>
          <tbody>
            {a.steps.map(st => (
              <tr key={st.step}>
                <td>{st.step}{!st.inReference && <small className="tag">not in design</small>}{st.conditional && <small className="tag">conditional</small>}</td>
                {a.variants.map(v => <td key={v.id} className="dot">{st.presence[v.id] ? <i className="yes" /> : <i className="no" />}</td>)}
                <td><div className="bar"><i style={{ width: pct(st.coverage) }} /></div><small>{pct(st.coverage)}</small></td>
                <td><span className={`kind ${st.kind}`}>{st.kind === 'core' ? 'Standardise' : st.kind === 'optional' ? 'Optional' : 'Local – review'}</span></td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="grid two" style={{ marginTop: 14 }}>
          <div>
            <h3>Merge candidates</h3>
            {a.mergeCandidates.length ? (
              <ul className="plain">
                {a.mergeCandidates.map((m, i) => (
                  <li key={i}><b>{m.a.split(' – ')[0]}</b> + <b>{m.b.split(' – ')[0]}</b> <span className="pill good">{pct(m.similarity)} similar</span></li>
                ))}
              </ul>
            ) : <p className="hint">No variants are similar enough (75%+) to merge directly.</p>}
          </div>
          <div>
            <h3>Treated as the same step</h3>
            {a.matches.length ? (
              <ul className="plain small">
                {a.matches.map(m => <li key={m.canon}><b>{m.canon}</b><br />{m.spellings.filter(x => x !== m.canon).join(' · ')}</li>)}
              </ul>
            ) : <p className="hint">All step names matched exactly.</p>}
          </div>
        </div>
      </section>
    </div>
  );
}

function Chips({ title, items, cls }: { title: string; items: string[]; cls: string }) {
  if (!items.length) return null;
  return (
    <div className="chips">
      <small>{title}</small>
      <div>{items.map(i => <span key={i} className={`chip ${cls}`}>{i}</span>)}</div>
    </div>
  );
}
