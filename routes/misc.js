'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { R, HttpError } = require('../lib/http');
const cfg = require('../lib/config');
const metrics = require('../lib/metrics');

const TITLES = { termos: 'Termos de uso', priv: 'Política de privacidade', contato: 'Contato' };
const FILES = { termos: 'termos.html', priv: 'privacidade.html' };
R.get('/api/content/:key', async ctx => {
  const k = ctx.params.key;
  if (!TITLES[k]) throw new HttpError(404, 'Página não encontrada.');
  if (k === 'contato') {
    if (!cfg.contactEmail) throw new HttpError(404, 'Contato não configurado.');
    const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    return { title: TITLES[k], html: `<p>Fale com a equipe do HAS BEAUTY pelo e-mail <b>${esc(cfg.contactEmail)}</b>.</p>` };
  }
  return { title: TITLES[k], html: fs.readFileSync(path.join(cfg.root, 'content', FILES[k]), 'utf8') };
});

R.get('/api/health', async () => {
  await require('../lib/db').one('SELECT 1 AS ok');
  return { ok: true, uptime: Math.round(process.uptime()) };
});
/* Pronto para receber tráfego: responde 503 enquanto o servidor está sendo desligado (balanceador tira a instância da rotação). */
R.get('/api/ready', async () => {
  await require('../lib/db').one('SELECT 1 AS ok');
  if (metrics.state.draining) throw new HttpError(503, 'Reiniciando.');
  return { ok: true };
});
R.get('/api/admin/metrics', { admin: true }, async () => ({ ...metrics.snapshot(), db: require('../lib/db').stats(), redis: require('../lib/redis').stats(), cache: require('../lib/rcache').stats(), storage: require('../lib/storage').stats(), hashing: require('../lib/security').hashStats() }));
