'use strict';
/* Entrada para a Vercel (função serverless). O site foi feito para um servidor sempre ligado (Render/Docker, veja LEIAME);
   na Vercel ele só funciona com banco PostgreSQL (DATABASE_URL) e, para fotos, armazenamento S3 — o disco da Vercel é temporário e somente leitura.
   Tudo é carregado DENTRO do try: se algo falhar, o navegador mostra o motivo em vez do "500 FUNCTION_INVOCATION_FAILED" genérico. */
process.env.NODE_ENV = process.env.NODE_ENV || 'production';
process.env.TRUST_PROXY = process.env.TRUST_PROXY || '1';
process.env.DATA_DIR = process.env.DATA_DIR || '/tmp/beautyhub'; // único lugar gravável; sem DATABASE_URL os dados somem a cada reinício

let app = null, ready = null;
function load() {
  if (app) return app;
  if (process.env.DATABASE_URL) {
    // Supabase/PgBouncer: o certificado do pooler não está na lista do Node (PG_SSL=require aceita) e "sslmode" na URL sobrescreveria isso.
    const [base, qs = ''] = process.env.DATABASE_URL.trim().split('?'), keep = qs.split('&').filter(x => x && !/^(sslmode|pgbouncer)=/.test(x));
    process.env.DATABASE_URL = base + (keep.length ? '?' + keep.join('&') : '');
    process.env.PG_SSL = process.env.PG_SSL || 'require';
    process.env.PG_POOL_MAX = process.env.PG_POOL_MAX || '3'; // cada instância da Vercel abre o seu próprio pool
  }
  const { handler } = require('../lib/http');
  ['auth', 'oauth', 'profile', 'pros', 'booking', 'chat', 'community', 'registration', 'posts', 'services', 'admin', 'misc'].forEach(r => require('../routes/' + r));
  return (app = { handler });
}
const boot = () => ready || (ready = (async () => {
  load();
  await require('../lib/db').init();
  await require('../lib/redis').init();
  require('../lib/cache').start();
})().catch(e => { ready = null; throw e; }));

module.exports = async (req, res) => {
  try {
    await boot();
    // rotinas diárias (avisos de plano, lembretes, limpeza): a Vercel chama /api/cron com "Authorization: Bearer $CRON_SECRET"
    if (req.url.split('?')[0] === '/api/cron') {
      if (!process.env.CRON_SECRET || req.headers.authorization !== 'Bearer ' + process.env.CRON_SECRET) { res.statusCode = 401; return res.end('unauthorized'); }
      await require('../lib/jobs').runAll();
      res.setHeader('Content-Type', 'application/json'); return res.end('{"ok":true}');
    }
    return app.handler(req, res);
  } catch (e) {
    console.error('[vercel] falha ao iniciar:', e && e.stack || e);
    if (res.headersSent) return res.end();
    res.statusCode = 503; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: 'Falha ao iniciar o site na Vercel.', motivo: process.env.HIDE_BOOT_ERROR === '1' ? undefined : String(e && e.message || e).slice(0, 400), node: process.version, temDATABASE_URL: !!process.env.DATABASE_URL, dica: 'Veja o LEIAME (Vercel). Depois que funcionar, defina HIDE_BOOT_ERROR=1 para esconder este detalhe.' }));
  }
};
