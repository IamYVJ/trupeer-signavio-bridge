// Local helper server: lets the browser app talk to a real Signavio tenant without exposing the login.
// Run:  npm run server   (then  npm run dev  in another terminal)
import { createServer } from 'node:http';
import * as sig from './signavio.mjs';
import * as ai from './ai.mjs';

const PORT = Number(process.env.PORT || 8787);
const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'content-type': type + '; charset=utf-8', 'cache-control': 'no-store' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};
const readBody = req => new Promise((ok, no) => {
  let d = '';
  req.on('data', c => { d += c; if (d.length > 8e6) no(new Error('Body too large')); });
  req.on('end', () => ok(d));
});

// Only this machine's own pages may talk to the helper (blocks other websites and DNS-rebinding tricks).
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const allowed = req => {
  if (!LOCAL.test(req.headers.host || '')) return false;
  const o = req.headers.origin;
  if (!o) return true;
  try { return LOCAL.test(new URL(o).host); } catch { return false; }
};

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (!allowed(req)) return send(res, 403, { error: 'Forbidden' });
  try {
    if (url.pathname === '/api/signavio/status') {
      const i = sig.info();
      if (!i.configured) return send(res, 200, { ok: false, base: i.base, error: 'No credentials in .env yet' });
      try { await sig.login(); return send(res, 200, { ok: true, base: i.base }); }
      catch (e) { return send(res, 200, { ok: false, base: i.base, error: e.message }); }
    }
    if (url.pathname === '/api/signavio/models' && req.method === 'GET') return send(res, 200, await sig.listModels());
    const m = url.pathname.match(/^\/api\/signavio\/models\/([^/]+)\/bpmn$/);
    if (m && req.method === 'GET') return send(res, 200, await sig.exportBpmn(decodeURIComponent(m[1])), 'application/xml');
    if (url.pathname === '/api/signavio/import' && req.method === 'POST') {
      const { xml, name, folder } = JSON.parse(await readBody(req));
      const r = await sig.importBpmn(xml, name, folder);
      return send(res, 200, { name, folder: folder || 'Shared documents (root)', ...r });
    }
    if (url.pathname === '/api/ai/status') return send(res, 200, { available: ai.available() });
    if (url.pathname === '/api/ai/sop' && req.method === 'POST') {
      const { transcript } = JSON.parse(await readBody(req));
      return send(res, 200, await ai.transcriptToSop(transcript));
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    send(res, 500, { error: e.message });
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Signavio helper listening on http://127.0.0.1:${PORT}`));
