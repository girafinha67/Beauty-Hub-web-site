'use strict';
/* Copia as imagens do disco local (DATA_DIR/uploads) para o bucket S3/R2 e confere cada uma (tamanho e ETag/MD5). NUNCA apaga nada, nem no disco nem no bucket.
     node scripts/files-migrate.js --dry-run              só mostra o que seria copiado
     node scripts/files-migrate.js                        copia o que falta (pode rodar várias vezes: o que já está certo é pulado)
     node scripts/files-migrate.js --verify-only          só confere (sai com erro se algo faltar ou diferir)
     node scripts/files-migrate.js --pull [--dry-run]    ROLLBACK: baixa do bucket para o disco o que faltar (sem apagar nada)
     opções: --dir <pasta> (padrão DATA_DIR/uploads)  --concurrency <n> (padrão 4)
   Precisa de S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID e S3_SECRET_ACCESS_KEY (e S3_PREFIX, se não for o padrão "uploads/"). */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

async function migrate({ client, dir, prefix, dryRun = false, verifyOnly = false, concurrency = 4, log = console.log }) {
  const NAME_RX = /^[a-f0-9]{32}\.(jpg|png|webp)$/, CT = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  const all = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const names = all.filter(n => NAME_RX.test(n)), ignored = all.filter(n => !NAME_RX.test(n));
  const r = { total: names.length, copied: 0, skipped: 0, wouldCopy: 0, missing: 0, mismatch: 0, failed: 0, bytes: 0, ignored: ignored.length, errors: [] };
  let i = 0;
  const same = (obj, buf, md5) => obj && obj.size === buf.length && (!/^[a-f0-9]{32}$/.test(obj.etag) || obj.etag === md5);
  async function one(name) {
    try {
      const buf = fs.readFileSync(path.join(dir, name)), md5 = crypto.createHash('md5').update(buf).digest('hex'), key = prefix + name;
      const have = await client.head(key);
      if (same(have, buf, md5)) { r.skipped++; return; }
      if (verifyOnly) { if (have) { r.mismatch++; r.errors.push(`${name}: no bucket com tamanho/conteúdo diferente`); } else { r.missing++; r.errors.push(`${name}: não está no bucket`); } return; }
      if (dryRun) { r.wouldCopy++; r.bytes += buf.length; return; }
      await client.put(key, buf, { contentType: CT[path.extname(name).slice(1)], cacheControl: 'public, max-age=31536000, immutable' });
      const after = await client.head(key);
      if (!same(after, buf, md5)) { r.mismatch++; r.errors.push(`${name}: copiado mas a conferência falhou`); return; }
      r.copied++; r.bytes += buf.length;
    } catch (e) { r.failed++; r.errors.push(`${name}: ${String(e.message).slice(0, 160)}`); }
  }
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, async () => { while (i < names.length) await one(names[i++]); }));
  log(`Arquivos no disco: ${r.total}${r.ignored ? ` (+${r.ignored} ignorados por não parecerem imagens do app)` : ''}`);
  log(verifyOnly ? `Conferidos OK: ${r.skipped} | ausentes: ${r.missing} | diferentes: ${r.mismatch} | erros: ${r.failed}`
    : dryRun ? `Já corretos no bucket: ${r.skipped} | seriam copiados: ${r.wouldCopy} (${(r.bytes / 1048576).toFixed(1)} MB) | erros: ${r.failed}`
    : `Já corretos: ${r.skipped} | copiados e conferidos: ${r.copied} (${(r.bytes / 1048576).toFixed(1)} MB) | divergentes: ${r.mismatch} | erros: ${r.failed}`);
  for (const e of r.errors.slice(0, 20)) log('  - ' + e);
  r.ok = !r.failed && !r.mismatch && !r.missing;
  return r;
}
/* Sentido contrário (rollback): baixa do bucket para o disco o que ainda não existe lá (ou difere), conferindo tamanho e MD5. Não apaga nada. */
async function pull({ client, dir, prefix, dryRun = false, concurrency = 4, log = console.log }) {
  const NAME_RX = /^[a-f0-9]{32}\.(jpg|png|webp)$/;
  fs.mkdirSync(dir, { recursive: true });
  const objs = []; for await (const o of client.list(prefix)) { const n = o.key.slice(prefix.length); if (NAME_RX.test(n)) objs.push({ name: n, size: o.size }); }
  const r = { total: objs.length, pulled: 0, skipped: 0, wouldPull: 0, failed: 0, bytes: 0, errors: [] };
  let i = 0;
  async function one({ name, size }) {
    try {
      const f = path.join(dir, name);
      if (fs.existsSync(f) && fs.statSync(f).size === size) { r.skipped++; return; }
      if (dryRun) { r.wouldPull++; r.bytes += size; return; }
      const res = await client.get(prefix + name); if (!res) throw new Error('sumiu do bucket durante a cópia');
      const buf = Buffer.from(await res.arrayBuffer()), etag = (res.headers.get('etag') || '').replace(/"/g, '');
      if (buf.length !== size) throw new Error('tamanho recebido diferente do listado');
      if (/^[a-f0-9]{32}$/.test(etag) && crypto.createHash('md5').update(buf).digest('hex') !== etag) throw new Error('conteúdo não confere com o ETag');
      const tmp = f + '.part'; fs.writeFileSync(tmp, buf); fs.renameSync(tmp, f); r.pulled++; r.bytes += buf.length;
    } catch (e) { r.failed++; r.errors.push(`${name}: ${String(e.message).slice(0, 160)}`); }
  }
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, async () => { while (i < objs.length) await one(objs[i++]); }));
  log(`Objetos no bucket: ${r.total} | já no disco: ${r.skipped} | ${dryRun ? 'seriam baixados' : 'baixados e conferidos'}: ${dryRun ? r.wouldPull : r.pulled} (${(r.bytes / 1048576).toFixed(1)} MB) | erros: ${r.failed}`);
  for (const e of r.errors.slice(0, 20)) log('  - ' + e);
  r.ok = !r.failed; return r;
}
module.exports = { migrate, pull };

if (require.main === module) {
  const cfg = require('../lib/config'), storage = require('../lib/storage'), a = process.argv.slice(2);
  const opt = n => { const k = a.indexOf('--' + n); return k >= 0 ? a[k + 1] : undefined; };
  (async () => {
    if (!storage.isS3) throw new Error('Defina S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID e S3_SECRET_ACCESS_KEY.');
    if (a.includes('--pull')) { const p = await pull({ client: storage.client, dir: opt('dir') || storage.UPLOADS, prefix: cfg.s3Prefix, dryRun: a.includes('--dry-run'), concurrency: +opt('concurrency') || 4 }); process.exit(p.ok ? 0 : 1); }
    const r = await migrate({ client: storage.client, dir: opt('dir') || storage.UPLOADS, prefix: cfg.s3Prefix, dryRun: a.includes('--dry-run'), verifyOnly: a.includes('--verify-only'), concurrency: +opt('concurrency') || 4 });
    process.exit(r.ok ? 0 : 1);
  })().catch(e => { console.error('ERRO:', e.message); process.exit(1); });
}
