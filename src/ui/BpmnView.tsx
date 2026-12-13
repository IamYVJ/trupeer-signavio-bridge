import { useEffect, useRef, useState } from 'react';
import Viewer from 'bpmn-js/lib/NavigatedViewer';

/** Shows a BPMN diagram. `marks` colours individual shapes (e.g. extra / moved steps). */
export function BpmnView({ xml, height = 360, marks }: { xml: string; height?: number; marks?: Record<string, string> }) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<any>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    viewer.current = new Viewer({ container: host.current! });
    return () => viewer.current?.destroy();
  }, []);

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        await viewer.current.importXML(xml);
        if (dead) return;
        const canvas = viewer.current.get('canvas');
        const fit = () => { canvas.resized(); canvas.zoom('fit-viewport', 'center'); };
        fit();
        requestAnimationFrame(fit); // once the layout has settled
        for (const ms of [120, 400]) setTimeout(() => { if (!dead) try { fit(); } catch { /* destroyed */ } }, ms);
        for (const [id, cls] of Object.entries(marks ?? {})) {
          try { canvas.addMarker(id, cls); } catch { /* element not drawn */ }
        }
        setErr('');
      } catch (e: any) {
        if (!dead) setErr(String(e?.message ?? e));
      }
    })();
    return () => { dead = true; };
  }, [xml, marks]);

  useEffect(() => {
    const el = host.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      try { const c = viewer.current.get('canvas'); c.resized(); c.zoom('fit-viewport', 'center'); } catch { /* not drawn yet */ }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="bpmn-wrap" style={{ height }}>
      <div ref={host} className="bpmn-host" />
      {err && <div className="bpmn-err">Could not draw this BPMN: {err}</div>}
    </div>
  );
}
