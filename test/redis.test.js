'use strict';
/* Redis opcional: limites e cache compartilhados, e comportamento quando o Redis cai ou nunca existiu. Precisa do binário redis-server (senão é pulado). */
/* helpers primeiro: ele define um DATA_DIR temporário ANTES de a configuração ser lida (senão os testes gravariam em data/ do projeto). */
require('./helpers');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const H = require('./redis-helpers');
const SKIP = !H.HAS_REDIS && 'precisa do redis-server no PATH';
let rport, rproc, R, T, D;
before(async () => {
  if (SKIP) return;
  rport = await H.freePort(); rproc = await H.startRedis(rport);
  process.env.REDIS_URL = 'redis://127.0.0.1:' + rport; process.env.REDIS_PREFIX = 'rt:';
  R = require('../lib/redis'); await R.init();
  const { boot } = require('./helpers'); T = await boot(); D = require('../lib/domain');
});
after(async () => { if (SKIP) return; try { T.server.close(); } catch { /* */ } await R.close(); try { await H.stopRedis(rproc); } catch { /* */ } });
const raw = async cmd => { const IORedis = require('ioredis'); const c = new IORedis(process.env.REDIS_URL); try { return await c[cmd[0]](...cmd.slice(1)); } finally { c.disconnect(); } };

test('limite compartilhado: dois limitadores com o mesmo nome contam juntos; janela expira; sem dados pessoais no Redis', { skip: SKIP }, async () => {
  const { limiter } = require('../lib/ratelimit');
  const a = limiter(3, 500, 'teste'), b = limiter(3, 500, 'teste'); // "duas instâncias": estado só no Redis
  await H.sleep(500 - (Date.now() % 500) + 5); // começa logo depois da virada da janela: as chamadas abaixo caem todas na mesma janela (sem efeito de borda)
  assert.deepEqual([await a('maria@exemplo.com'), await b('maria@exemplo.com'), await a('maria@exemplo.com')], [true, true, true]);
  assert.equal(await b('maria@exemplo.com'), false, 'o 4º passa do limite mesmo vindo do outro limitador');
  assert.equal(await a('outra@exemplo.com'), true, 'outra chave tem contagem própria');
  const keys = await raw(['keys', 'rt:rl:*']); assert.ok(keys.length >= 2);
  assert.ok(!keys.join(' ').includes('maria') && !keys.join(' ').includes('exemplo'), 'chaves só com hash');
  await H.sleep(1100); // a janela deslizante esvazia (e as chaves expiram sozinhas)
  assert.equal(await b('maria@exemplo.com'), true);
  assert.equal((await raw(['keys', 'rt:rl:teste:*'])).length <= 1, true, 'chaves antigas expiraram');
  assert.throws(() => limiter(1, 1000), /nome é obrigatório/);
});

test('cache compartilhado: resposta vai ao Redis, escrita invalida a versão, avalanche vira um cálculo só', { skip: SKIP }, async () => {
  const get = () => fetch(T.base + '/api/pros?av=1', { headers: { 'X-BH': '1' } });
  const rc = await get(); assert.equal(rc.headers.get('x-cache'), null); await rc.arrayBuffer();
  assert.equal((await raw(['keys', 'rt:rc:*'])).filter(k => !k.endsWith(':lock')).length >= 1, true, 'resposta guardada no Redis');
  const h = await get(); assert.equal(h.headers.get('x-cache'), 'HIT'); await h.arrayBuffer();
  const v0 = Number(await raw(['get', 'rt:ver']) || 0);
  const u = T.client(); assert.equal((await u.post('/api/auth/signup', { nome: 'Maria Silva', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'encontrar', papel: 'Cliente', doc: require('./helpers').CPF[0], email: 'm@x.com' })).status, 200);
  assert.ok(Number(await raw(['get', 'rt:ver'])) > v0, 'a escrita subiu a versão global');
  let calls = 0; const orig = D.loadPros; D.loadPros = async (...a) => { calls++; await H.sleep(60); return orig(...a); };
  try {
    const rs = await Promise.all(Array.from({ length: 40 }, () => get()));
    assert.ok(rs.every(r => r.status === 200)); await Promise.all(rs.map(r => r.arrayBuffer()));
    assert.equal(calls, 1, '40 pedidos idênticos simultâneos = 1 cálculo');
  } finally { D.loadPros = orig; }
  const s = require('../lib/rcache').stats(); assert.ok(s.coalesced >= 30, 'pedidos juntados: ' + s.coalesced);
});

test('Redis cai: o app segue sem erro (modo local) e volta a usar o Redis quando ele retorna', { skip: SKIP }, async () => {
  const { limiter } = require('../lib/ratelimit'); const lim = limiter(2, 60000, 'queda');
  assert.equal(await lim('k'), true); const before = R.stats(); assert.equal(before.up, true);
  await H.stopRedis(rproc);
  await H.until(() => !R.up(), 4000);
  const t0 = Date.now();
  const r1 = await fetch(T.base + '/api/pros?av=2', { headers: { 'X-BH': '1' } }); assert.equal(r1.status, 200); await r1.arrayBuffer();
  const u = T.client(); const su = await u.post('/api/auth/signup', { nome: 'Joana Lima', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'encontrar', papel: 'Cliente', doc: require('./helpers').CPF[1], email: 'j@x.com' });
  assert.equal(su.status, 200, 'escrita funciona com Redis fora');
  assert.equal(await lim('k2'), true); assert.equal(await lim('k2'), true); assert.equal(await lim('k2'), false, 'limite continua valendo, agora local');
  assert.ok(Date.now() - t0 < 1500, 'sem lentidão com o Redis fora: ' + (Date.now() - t0) + ' ms');
  const during = R.stats(); assert.equal(during.up, false); assert.ok(during.fallbacks > before.fallbacks && during.rateLocal > before.rateLocal);
  rproc = await H.startRedis(rport);
  assert.ok(await H.until(() => R.up(), 10000), 'reconecta sozinho');
  const rr = R.stats().rateRedis; await lim('k3'); assert.ok(R.stats().rateRedis > rr, 'voltou a contar no Redis');
});

test('inicialização com Redis inexistente: o servidor sobe e atende (modo local)', { skip: SKIP }, async () => {
  const port = await H.freePort(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bhr-'));
  const t0 = Date.now(); const out = [];
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(port), DATA_DIR: dir, REDIS_URL: 'redis://127.0.0.1:1', DATABASE_URL: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', d => out.push(String(d))); p.stderr.on('data', d => out.push(String(d)));
  try {
    const ok = await H.until(async () => { try { return (await fetch(`http://127.0.0.1:${port}/api/health`)).ok; } catch { return false; } }, 10000);
    assert.ok(ok, 'servidor respondeu: ' + out.join('').slice(-300)); assert.ok(Date.now() - t0 < 6000, 'subiu em ' + (Date.now() - t0) + ' ms');
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/ready`)).status, 200);
    assert.match(out.join(''), /redis_indisponivel_no_inicio/);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/pros`, { headers: { 'X-BH': '1' } })).status, 200);
  } finally { p.kill(); }
});
