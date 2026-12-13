// Quick check of the live connection:  npm run probe
import * as sig from './signavio.mjs';
const i = sig.info();
console.log('Base:', i.base, '| credentials in .env:', i.configured ? 'yes' : 'NO', '| tenant set:', i.tenant ? 'yes' : 'no');
try {
  console.log('Login OK via', await sig.login());
  const models = await sig.listModels();
  console.log(`Found ${models.length} models. First few:`);
  models.slice(0, 8).forEach(m => console.log(' -', m.id, '|', m.folder, '/', m.name));
  if (models[0]) {
    const xml = await sig.exportBpmn(models[0].id);
    console.log('Exported BPMN from first model:', xml.length, 'characters, starts with:', xml.slice(0, 60).replace(/\s+/g, ' '));
  }
} catch (e) { console.error('FAILED:', e.message); process.exitCode = 1; }
