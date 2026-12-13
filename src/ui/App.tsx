import { useEffect, useMemo, useState } from 'react';
import { connect, type SignavioClient } from '../signavio/client';
import { analyse } from '../core/variance';
import { referenceModel, sampleVariants } from '../sample/p2p';
import type { ProcessModel, Variant } from '../core/types';
import { ImportPanel } from './ImportPanel';
import { GeneratePanel } from './GeneratePanel';
import { VariancePanel } from './VariancePanel';
import { StandardPanel } from './StandardPanel';

export interface Shared {
  client: SignavioClient;
  reference: ProcessModel;
  setReference: (m: ProcessModel) => void;
  variants: Variant[];
  setVariants: (v: Variant[]) => void;
  addVariant: (name: string, model: ProcessModel, cases?: number) => void;
  notify: (msg: string, kind?: 'ok' | 'err') => void;
  goto: (tab: Tab) => void;
}

const TABS = [
  { id: 'import', n: 1, title: 'Signavio → Trupeer', sub: 'Import process maps' },
  { id: 'generate', n: 2, title: 'Generate BPMN', sub: 'From SOP / transcript' },
  { id: 'variance', n: 3, title: 'Variance analysis', sub: 'Designed vs. practised' },
  { id: 'standard', n: 4, title: 'Standardise → Signavio', sub: 'Push results back' },
] as const;
export type Tab = (typeof TABS)[number]['id'];

export function App() {
  const [tab, setTab] = useState<Tab>('import');
  const [client, setClient] = useState<SignavioClient | null>(null);
  const [liveNote, setLiveNote] = useState('');
  const [reference, setReference] = useState<ProcessModel>(referenceModel);
  const [variants, setVariants] = useState<Variant[]>(sampleVariants);
  const [core, setCore] = useState(0.6);
  const [optional, setOptional] = useState(0.25);
  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'err' } | null>(null);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));
  const flipTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* private mode */ }
  };

  useEffect(() => {
    connect().then(r => {
      setClient(r.client);
      if (r.liveError) setLiveNote(`Live Signavio not ready: ${r.liveError}. Using the mock.`);
    });
  }, []);

  const notify = (msg: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), 6000);
  };
  const addVariant = (name: string, model: ProcessModel, cases = 100) => {
    const id = 'v' + Date.now().toString(36);
    setVariants(vs => [...vs, { id, name, cases, model }]);
    notify(`Added "${name}" as a variant (${cases} cases). See the Variance tab.`);
  };

  const analysis = useMemo(() => analyse(reference, variants, core, optional), [reference, variants, core, optional]);

  if (!client) return <div className="boot">Connecting…</div>;
  const shared: Shared = { client, reference, setReference, variants, setVariants, addVariant, notify, goto: setTab };

  return (
    <div className="app">
      <header>
        <div className="brand">
          <div className="logo">T</div>
          <div>
            <h1>Process Bridge <span>Trupeer × SAP Signavio</span></h1>
            <p>Bring processes in, see how they really run, standardise them, and push the result back.</p>
          </div>
        </div>
        <button className="link" onClick={() => { setReference(referenceModel); setVariants(sampleVariants); notify('Analysis reset to the sample Procure-to-Pay data.'); }}>
          Reset analysis to sample data
        </button>
        <div className={`mode ${client.mode}`} title={liveNote || client.label}>
          <i /> {client.mode === 'live' ? 'Connected to Signavio' : 'Demo mode: mock Signavio'}
        </div>
        <button className="theme-toggle" onClick={flipTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
          {theme === 'dark' ? '☀' : '☾'}
        </button>
      </header>
      {liveNote && <div className="note warn">{liveNote}</div>}

      <nav>
        {TABS.map(t => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            <b>{t.n}</b>
            <span>{t.title}<small>{t.sub}</small></span>
          </button>
        ))}
      </nav>

      <main>
        {tab === 'import' && <ImportPanel s={shared} />}
        {tab === 'generate' && <GeneratePanel s={shared} />}
        {tab === 'variance' && (
          <VariancePanel s={shared} a={analysis} core={core} optional={optional} setCore={setCore} setOptional={setOptional} />
        )}
        {tab === 'standard' && <StandardPanel s={shared} a={analysis} />}
      </main>

      {toast && <div className={`toast ${toast.kind}`} onClick={() => setToast(null)}>{toast.msg}</div>}
      <footer>
        Prototype. Sample data is fictional. {client.mode === 'mock' ? 'Signavio is simulated in your browser; the same code runs against a real tenant through the local helper server.' : 'Talking to your Signavio tenant through the local helper server.'}
      </footer>
    </div>
  );
}
