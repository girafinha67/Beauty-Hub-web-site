'use strict';
/* Confere imagens x banco de dados (SQLite ou PostgreSQL, o que DATABASE_URL indicar). Por padrão só RELATA.
     node scripts/files-check.js                                     ausentes (o banco aponta, mas não existe) e órfãs (existem, ninguém aponta)
     node scripts/files-check.js --delete-orphans --yes              apaga as órfãs com mais de --min-age-hours (padrão 24) do bucket e do disco
   O prazo mínimo evita apagar uma foto que acabou de ser enviada e ainda não foi gravada no banco. */
const fs = require('node:fs');
const path = require('node:path');

async function check({ db, storage, cfg, minAgeHours = 24, deleteOrphans = false, log = console.log }) {
  const NAME_RX = storage.NAME_RX, refs = new Set();
  for (const [sql, col] of [['SELECT photo AS u FROM setups', 'u'], ['SELECT banner AS u FROM setups', 'u'], ['SELECT file AS u FROM photos', 'u'], ['SELECT photo AS u FROM posts', 'u']])
    for (const row of await db.all(sql)) { const n = storage.nameOf(row[col]); if (n) refs.add(n); }
  const present = new Map(); // nome -> { bucket, disk, size, modified }
  const note = (n, w, size, modified) => { const e = present.get(n) || { bucket: false, disk: false, size: 0, modified: 0 }; e[w] = true; e.size = size; e.modified = Math.max(e.modified, modified); present.set(n, e); };
  if (storage.isS3) for await (const o of storage.client.list(cfg.s3Prefix)) { const n = o.key.slice(cfg.s3Prefix.length); if (NAME_RX.test(n)) note(n, 'bucket', o.size, o.modified); }
  if (fs.existsSync(storage.UPLOADS)) for (const n of fs.readdirSync(storage.UPLOADS)) if (NAME_RX.test(n)) { const s = fs.statSync(path.join(storage.UPLOADS, n)); note(n, 'disk', s.size, s.mtimeMs); }
  const missing = [...refs].filter(n => !present.has(n));
  const cutoff = Date.now() - minAgeHours * 3600e3;
  const orphans = [...present].filter(([n]) => !refs.has(n)), old = orphans.filter(([, e]) => e.modified <= cutoff);
  log(`Referenciadas no banco: ${refs.size} | no armazenamento: ${present.size}`);
  log(`Ausentes (banco aponta, arquivo não existe): ${missing.length}${missing.length ? ' ex.: ' + missing.slice(0, 3).join(', ') : ''}`);
  log(`Órfãs (existem, ninguém aponta): ${orphans.length} (${old.length} com mais de ${minAgeHours} h, ${(old.reduce((s, [, e]) => s + e.size, 0) / 1048576).toFixed(1)} MB)`);
  let deleted = 0;
  if (deleteOrphans) { for (const [n] of old) { await storage.remove('/uploads/' + n); deleted++; } log(`Apagadas: ${deleted}`); }
  else if (old.length) log('Nada foi apagado. Para remover as órfãs antigas: node scripts/files-check.js --delete-orphans --yes');
  return { referenced: refs.size, stored: present.size, missing, orphans: orphans.map(([n]) => n), oldOrphans: old.map(([n]) => n), deleted };
}
module.exports = { check };

if (require.main === module) {
  const cfg = require('../lib/config'), storage = require('../lib/storage'), db = require('../lib/db'), a = process.argv.slice(2);
  const hours = a.includes('--min-age-hours') ? +a[a.indexOf('--min-age-hours') + 1] : 24;
  (async () => {
    const del = a.includes('--delete-orphans');
    if (del && !a.includes('--yes')) throw new Error('Isto APAGA arquivos. Confirme com: node scripts/files-check.js --delete-orphans --yes');
    await db.init();
    const r = await check({ db, storage, cfg, minAgeHours: hours, deleteOrphans: del });
    await db.close(); process.exit(r.missing.length ? 1 : 0);
  })().catch(e => { console.error('ERRO:', e.message); process.exit(1); });
}
