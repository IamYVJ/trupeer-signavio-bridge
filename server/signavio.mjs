// Tiny Signavio Process Manager client for Node (no dependencies).
// Credentials come from the .env file on THIS machine only; nothing is logged or sent anywhere else.

import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

const BASE = (process.env.SIGNAVIO_BASE || 'https://editor.signavio.com').replace(/\/$/, '');
const USER = process.env.SIGNAVIO_USER || '';
const PASS = process.env.SIGNAVIO_PASSWORD || '';
const TENANT = process.env.SIGNAVIO_TENANT || '';
// The import path differs between docs/versions; keep it overridable until verified on a real tenant.
const IMPORT_PATH = process.env.SIGNAVIO_IMPORT_PATH || '/p/bpmn2_0-import';

let session = null; // { token, cookie }

export const info = () => ({ base: BASE, configured: Boolean(USER && PASS), tenant: Boolean(TENANT) });

export async function login() {
  if (!USER || !PASS) throw new Error('No credentials: copy .env.example to .env and fill in SIGNAVIO_USER and SIGNAVIO_PASSWORD.');
  const body = new URLSearchParams({ name: USER, password: PASS, tokenonly: 'true' });
  if (TENANT) body.set('tenant', TENANT);
  let lastErr = '';
  for (const path of ['/p/authenticate', '/p/login']) {
    const r = await fetch(BASE + path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/plain, */*' },
      body,
      redirect: 'manual',
    });
    const text = (await r.text()).trim();
    if (r.ok && text && !text.startsWith('<') && text.length < 4000) {
      const cookies = (r.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]);
      session = { token: text, cookie: [`JSESSIONID=${text}`, ...cookies].join('; '), loginPath: path };
      return session.loginPath;
    }
    lastErr = `${path} -> HTTP ${r.status} ${text.slice(0, 160).replace(/\s+/g, ' ')}`;
  }
  throw new Error('Signavio login failed: ' + lastErr);
}

async function api(path, init = {}, retry = true) {
  if (!session) await login();
  const r = await fetch(BASE + path, {
    ...init,
    headers: { ...(init.headers || {}), 'x-signavio-id': session.token, cookie: session.cookie, accept: init.accept || '*/*' },
    redirect: 'manual',
  });
  if ((r.status === 401 || r.status === 403 || r.status === 302) && retry) { session = null; return api(path, init, false); }
  return r;
}

const clean = v => String(v ?? '')
  .replace(/&ndash;/g, '–').replace(/&mdash;/g, '—').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
  .replace(/\s+/g, ' ').trim();

const json = async r => {
  const t = await r.text();
  if (!r.ok) throw new Error(`Signavio returned HTTP ${r.status}.`);
  return JSON.parse(t);
};

/** Walk the folder tree (folders in parallel) and list every BPMN 2.0 model. */
export async function listModels({ maxDepth = 5, maxItems = 400 } = {}) {
  const out = [];
  const walk = async (path, trail, depth) => {
    const items = await json(await api(path, { accept: 'application/json' }));
    const subs = [];
    for (const it of Array.isArray(items) ? items : []) {
      const name = clean(it.rep?.name ?? it.name);
      if (it.rel === 'mod') {
        const type = it.rep?.type || '';
        if (it.rep?.deleted || !/BPMN 2\.0/i.test(type)) continue; // value chains / DMN have no BPMN export
        if (out.length < maxItems)
          out.push({ id: String(it.href).replace(/^\/model\//, ''), name, folder: trail.map(clean).join(' / '), revision: it.rep?.revision });
      } else if (it.rel === 'dir' && depth < maxDepth && !it.rep?.deleted) {
        subs.push(walk(`/p/directory/${String(it.href).replace(/^\/directory\//, '')}`, [...trail, name], depth + 1));
      }
    }
    await Promise.all(subs);
  };
  await walk('/p/directory', [], 0);
  return out.sort((a, b) => (a.folder + a.name).localeCompare(b.folder + b.name));
}

export async function exportBpmn(id) {
  const r = await api(`/p/model/${encodeURIComponent(id)}/bpmn2_0_xml`, { accept: 'application/xml' });
  const t = await r.text();
  if (!r.ok) throw new Error(r.status === 400 ? 'Signavio cannot export this model as BPMN 2.0 (not a BPMN process).' : `Signavio returned HTTP ${r.status}.`);
  return t;
}

export async function rootFolderId() {
  const items = await json(await api('/p/directory', { accept: 'application/json' }));
  const d = items.find(i => i.rel === 'dir');
  return d ? String(d.href).replace(/^\/directory\//, '') : null;
}

export async function importBpmn(xml, name, folder) {
  const dir = folder || (await rootFolderId());
  const form = new FormData();
  form.set('bpmn2_0file', new Blob([xml], { type: 'text/xml' }), `${name.replace(/[^\w.-]+/g, '_')}.bpmn`);
  if (dir) form.set('directory', `/directory/${dir}`);
  const r = await api(IMPORT_PATH, { method: 'POST', body: form, accept: 'application/json' });
  const t = await r.text();
  if (!r.ok) {
    let msg = t.slice(0, 200);
    try { const j = JSON.parse(t); msg = (j.errors || [j.message]).join(', '); } catch { /* keep text */ }
    throw new Error(`Signavio refused the import (HTTP ${r.status}): ${msg}`);
  }
  let res = {};
  try { res = JSON.parse(t); } catch { /* not JSON */ }
  if (res.errors?.length) throw new Error('Signavio rejected the BPMN: ' + res.errors.join(', '));
  return { id: res.mainModelId || (res.createdIds || [])[0] || 'imported', warnings: res.warnings || [] };
}
