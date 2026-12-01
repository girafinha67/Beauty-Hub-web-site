'use strict';
/* Entrada para a Vercel (função serverless). O site foi feito para um servidor sempre ligado (Render/Docker, veja LEIAME);
   na Vercel ele só funciona com banco PostgreSQL (DATABASE_URL) e, para fotos, armazenamento S3/R2 — o disco da Vercel é temporário. */
process.env.NODE_ENV = process.env.NODE_ENV || 'production';
process.env.TRUST_PROXY = process.env.TRUST_PROXY || '1';
if (!process.env.DATABASE_URL) process.env.DATA_DIR = process.env.DATA_DIR || '/tmp/beautyhub'; // só para não quebrar sem banco: os dados somem a cada reinício
if (process.env.DATABASE_URL) {
  // Supabase/PgBouncer: certificado do pooler não está na lista do Node (PG_SSL=require aceita) e "sslmode" na URL sobrescreveria isso.
  process.env.DATABASE_URL = process.env.DATABASE_URL.replace(/([?&])(sslmode|pgbouncer)=[^&]*&?/g, '$1').replace(/[?&]$/, '');
  process.env.PG_SSL = process.env.PG_SSL || 'require';
  process.env.PG_POOL_MAX = process.env.PG_POOL_MAX || '3'; // cada instância da Vercel abre o seu próprio pool: poucas conexões por instância
}
const cfg = require('../lib/config');
const { handler } = require('../lib/http');
['auth', 'oauth', 'profile', 'pros', 'booking', 'chat', 'community', 'registration', 'posts', 'services', 'admin', 'misc'].forEach(r => require('../routes/' + r));

let ready = null;
const boot = () => ready || (ready = (async () => {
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
    return handler(req, res);
  } catch (e) {
    console.error('[vercel] falha ao iniciar:', e && e.stack || e);
    res.statusCode = 503; res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Serviço indisponível: confira DATABASE_URL e as variáveis no painel da Vercel.' }));
  }
};
