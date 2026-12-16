'use strict';
/* Função da Vercel para tudo que começa com /api/ (vercel.json reescreve /api/* para esta função) (as páginas, CSS, JS e imagens do site saem direto da CDN, pasta public/).
   Reaproveita as mesmas rotas do servidor tradicional (Render/Docker). Na Vercel o site precisa de:
   DATABASE_URL (PostgreSQL), S3_* + MEDIA_BASE_URL (fotos) e, recomendado, REDIS_URL (limite de tentativas e cache entre instâncias). */
const os = require('node:os'), path = require('node:path');

process.env.NODE_ENV = process.env.NODE_ENV || 'production';
process.env.TRUST_PROXY = process.env.TRUST_PROXY || '1';
process.env.DATA_DIR = process.env.DATA_DIR || path.join(os.tmpdir(), 'beautyhub'); // o disco da função é só leitura, exceto a pasta temporária
if (process.env.DATABASE_URL) {
  // pooler do Supabase: o certificado dele não está na lista do Node (PG_SSL=require aceita) e "sslmode" na URL sobrescreveria isso
  const [base, qs = ''] = process.env.DATABASE_URL.trim().split('?'), keep = qs.split('&').filter(x => x && !/^(sslmode|pgbouncer)=/.test(x));
  process.env.DATABASE_URL = base + (keep.length ? '?' + keep.join('&') : '');
  process.env.PG_SSL = process.env.PG_SSL || 'require';
  process.env.PG_POOL_MAX = process.env.PG_POOL_MAX || '3'; // cada instância abre o seu próprio pool
}

let handler = null, ready = null;
const boot = () => ready || (ready = (async () => {
  if (process.env.VERCEL && !process.env.DATABASE_URL) throw new Error('DATABASE_URL não está definida. Na Vercel o site precisa de um PostgreSQL (ex.: Supabase).');
  ({ handler } = require('../lib/http'));
  ['auth', 'oauth', 'profile', 'pros', 'booking', 'chat', 'community', 'registration', 'posts', 'services', 'admin', 'misc', 'stats', 'waitlist', 'demo', 'v3', 'moderation'].forEach(r => require('../routes/' + r));
  await require('../lib/db').init();     // cria/atualiza as tabelas (migrações)
  await require('../lib/redis').init();
  require('../lib/cache').start();
})().catch(e => { ready = null; throw e; }));

module.exports = async (req, res) => {
  try {
    await boot();
    if (req.url.split('?')[0] === '/api/cron') { // rotinas diárias; a Vercel envia "Authorization: Bearer $CRON_SECRET"
      if (!process.env.CRON_SECRET || req.headers.authorization !== 'Bearer ' + process.env.CRON_SECRET) { res.statusCode = 401; return res.end('unauthorized'); }
      await require('../lib/jobs').runAll();
      res.setHeader('Content-Type', 'application/json'); return res.end('{"ok":true}');
    }
    return handler(req, res);
  } catch (e) {
    console.error('[vercel] falha ao iniciar:', e && e.stack || e);
    if (res.headersSent) return res.end();
    res.statusCode = 503; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: 'Falha ao iniciar o servidor na Vercel.', motivo: process.env.HIDE_BOOT_ERROR === '1' ? undefined : String(e && e.message || e).slice(0, 400), node: process.version }));
  }
};
