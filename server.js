'use strict';
// Mais threads para scrypt (login), zlib e arquivos não disputarem as 4 padrão. Precisa vir antes de qualquer uso do pool.
if (!process.env.UV_THREADPOOL_SIZE) process.env.UV_THREADPOOL_SIZE = '8';
const http = require('node:http');
const cfg = require('./lib/config');
const db = require('./lib/db');
const { handler } = require('./lib/http');
const { startJobs } = require('./lib/jobs');
['auth', 'oauth', 'profile', 'pros', 'booking', 'chat', 'community', 'registration', 'posts', 'services', 'admin', 'misc', 'stats', 'waitlist', 'demo', 'v3', 'moderation'].forEach(r => require('./routes/' + r));

async function start(port = cfg.port) {
  await db.init();
  await require('./lib/redis').init(); // opcional e não bloqueante: sem Redis (ou fora do ar) o app segue em modo local
  require('./lib/cache').start();
  if (cfg.prod && (cfg.rateRead !== 900 || cfg.rateWrite !== 120)) require('./lib/metrics').log('warn', 'limites_de_ip_alterados', { leitura: cfg.rateRead, escrita: cfg.rateWrite, dica: 'RATE_LIMIT_* só deve ser alterado em staging para teste de carga.' });
  if (cfg.prod && cfg.mpToken && !cfg.mpWebhookSecret) require('./lib/metrics').log('warn', 'webhook_sem_assinatura', { dica: 'MP_ACCESS_TOKEN definido sem MP_WEBHOOK_SECRET: avisos de pagamento falsos não são barrados pela assinatura (o pagamento ainda é reconferido na API do Mercado Pago). Defina MP_WEBHOOK_SECRET.' });
  if (cfg.databaseUrl && !require('./lib/storage').isS3) require('./lib/metrics').log('warn', 'imagens_em_disco_local', { dica: 'PostgreSQL ativo, mas as imagens ainda ficam no disco local: não rode várias instâncias até configurar S3_* (R2).' });
  const server = http.createServer(handler);
  server.requestTimeout = 120000; /* fotos de celular em rede lenta levam mais de 30 s para chegar */ server.keepAliveTimeout = 65000; server.headersTimeout = 66000;
  server.on('close', () => { require('./lib/redis').close(); }); // sem isto as conexões do Redis mantêm o processo vivo
  return new Promise(res => server.listen(port, () => res(server)));
}
module.exports = { start };

const metrics = require('./lib/metrics');
process.on('uncaughtException', e => metrics.log('error', 'uncaughtException', { err: String(e && e.stack || e).slice(0, 800) }));
process.on('unhandledRejection', e => metrics.log('error', 'unhandledRejection', { err: String(e && e.stack || e).slice(0, 800) }));

if (require.main === module) {
  start().then(s => {
    console.log(`Beauty Hub rodando em ${cfg.baseUrl} (porta ${s.address().port})`);
    if (!cfg.resendKey) console.log('Aviso: RESEND_API_KEY não configurada — e-mails (redefinir senha) aparecem só neste log.');
    if (!cfg.mpToken) console.log('Aviso: MP_ACCESS_TOKEN não configurado — pagamento online desativado (o admin confirma manualmente).');
    startJobs();
    let stopping = false;
    /* Desligamento gracioso: (1) /api/ready passa a 503 e as respostas levam "Connection: close", então o balanceador tira esta instância da rotação;
       (2) segue atendendo por DRAIN_DELAY_MS (o balanceador demora alguns segundos para perceber); (3) para de aceitar conexões novas;
       (4) deixa as requisições em andamento terminarem, até SHUTDOWN_TIMEOUT_MS; (5) fecha Redis e banco e sai com código 0. */
    const stop = async sig => {
      if (stopping) return; stopping = true;
      const t0 = Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms));
      metrics.state.draining = true;
      metrics.log('info', 'desligando', { sinal: sig, drenarMs: cfg.drainDelayMs, limiteMs: cfg.shutdownTimeoutMs });
      await sleep(cfg.drainDelayMs);
      const closed = new Promise(res => s.close(res));
      const tick = setInterval(() => s.closeIdleConnections && s.closeIdleConnections(), 250);
      const forced = await Promise.race([closed.then(() => false), sleep(Math.max(0, cfg.shutdownTimeoutMs - (Date.now() - t0))).then(() => true)]);
      clearInterval(tick);
      if (forced && s.closeAllConnections) { metrics.log('warn', 'desligamento_forcado', { dica: 'havia requisições em andamento acima de SHUTDOWN_TIMEOUT_MS' }); s.closeAllConnections(); }
      try { await require('./lib/redis').close(); await require('./lib/db').close(); } catch { /* já fechado */ }
      metrics.log('info', 'desligado', { ms: Date.now() - t0, forcado: forced });
      process.exit(0);
    };
    process.on('SIGTERM', () => stop('SIGTERM')); process.on('SIGINT', () => stop('SIGINT'));
  }).catch(e => { // por exemplo, PostgreSQL configurado mas fora do ar: falha alto e encerra (a hospedagem reinicia e avisa) em vez de cair em outro banco
    metrics.log('error', 'falha_ao_iniciar', { driver: require('./lib/db').driver, err: String(e && e.message || e).slice(0, 300) });
    process.exit(1);
  });
}
