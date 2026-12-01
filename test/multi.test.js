'use strict';
/* Duas instâncias REAIS (processos separados) com o mesmo PostgreSQL e o mesmo Redis. Roda via: node test/run-pg.js (precisa de redis-server no PATH). */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Client } = require('pg');
const H = require('./redis-helpers');
const { CPF } = require('./helpers');
const SKIP = (!process.env.DATABASE_URL && 'precisa de PostgreSQL (node test/run-pg.js)') || (!H.HAS_REDIS && 'precisa do redis-server no PATH');
let rport, rproc, A, B, adminCookie;
const logs = { A: [], B: [] };

/* MULTI_NOREDIS=1 sobe as instâncias sem Redis: experimento de controle, os testes de estado compartilhado devem FALHAR. */
function startInstance(name, port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bhm-' + name + '-'));
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], {
    cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, REDIS_URL: process.env.MULTI_NOREDIS ? '' : 'redis://127.0.0.1:' + rport, REDIS_PREFIX: 'mi:', TRUST_PROXY: '1', PG_SSL: 'disable', SLOW_REQUEST_MS: '60000' }
  });
  p.stdout.on('data', d => logs[name].push(String(d))); p.stderr.on('data', d => logs[name].push(String(d)));
  return { name, port, p, base: 'http://127.0.0.1:' + port };
}
const call = async (inst, method, url, { body, ip, cookie } = {}) => {
  const r = await fetch(inst.base + url, { method, headers: { 'X-BH': '1', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(ip ? { 'True-Client-IP': ip } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch { /* */ }
  return { status: r.status, body: j, cache: r.headers.get('x-cache'), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};
const metrics = async inst => (await call(inst, 'GET', '/api/admin/metrics', { cookie: adminCookie })).body;
const login = (inst, ip, email) => call(inst, 'POST', '/api/auth/login', { ip, body: { email, senha: 'errada@123' } });

before(async () => {
  if (SKIP) return;
  rport = await H.freePort(); rproc = await H.startRedis(rport);
  const [pa, pb] = [await H.freePort(), await H.freePort()];
  A = startInstance('A', pa); B = startInstance('B', pb); // sobem juntos: as duas tentam migrar o esquema ao mesmo tempo
  for (const i of [A, B]) assert.ok(await H.until(async () => { try { return (await fetch(i.base + '/api/health')).ok; } catch { return false; } }, 20000), `instância ${i.name} não subiu: ` + logs[i.name].join('').slice(-400));
  const s = await call(A, 'POST', '/api/auth/signup', { body: { nome: 'Admin Geral', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'encontrar', papel: 'Cliente', doc: CPF[0], email: 'admin@x.com' } });
  assert.equal(s.status, 200); adminCookie = s.cookie;
  const c = new Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); await c.query(`UPDATE accounts SET role='admin' WHERE email='admin@x.com'`); await c.end();
});
after(async () => { if (SKIP) return; for (const i of [A, B]) try { i.p.kill(); } catch { /* */ } try { await H.stopRedis(rproc); } catch { /* */ } });

test('as duas instâncias sobem juntas, migram sem conflito e enxergam o mesmo Redis', { skip: SKIP }, async () => {
  const [ma, mb] = [await metrics(A), await metrics(B)];
  assert.equal(ma.db.driver, 'postgres'); assert.equal(mb.db.driver, 'postgres');
  assert.equal(ma.redis.up, true); assert.equal(mb.redis.up, true);
  assert.equal((await call(A, 'GET', '/api/me', { cookie: adminCookie })).body.account.nome, 'Admin Geral');
  assert.equal((await call(B, 'GET', '/api/me', { cookie: adminCookie })).body.account.nome, 'Admin Geral', 'a sessão vale nas duas (está no banco)');
});

test('limite de login é global: 5 tentativas em A + 4 em B bloqueiam a 9ª, embora cada instância tenha visto menos de 8', { skip: SKIP }, async () => {
  const ip = '7.7.7.7', email = 'alvo@x.com', seen = [];
  for (let i = 0; i < 9; i++) seen.push((await login(i % 2 ? B : A, ip, email)).status);
  assert.deepEqual(seen, [401, 401, 401, 401, 401, 401, 401, 401, 429], JSON.stringify(seen)); // A viu 5, B viu 4: sem estado compartilhado a 9ª seria 401
  assert.equal((await login(A, ip, email)).status, 429); assert.equal((await login(B, ip, email)).status, 429);
});

test('uma escrita em A invalida o cache de B em milissegundos (não em 5 s)', { skip: SKIP }, async () => {
  const url = '/api/listings?mod=educacao';
  let r = await call(B, 'GET', url); assert.equal(r.body.total, 0); r = await call(B, 'GET', url); assert.equal(r.cache, 'HIT', 'B guardou em cache');
  const t0 = Date.now();
  const w = await call(A, 'POST', '/api/listings', { cookie: adminCookie, body: { mod: 'educacao', title: 'Curso de lash', desc: 'Curso completo de extensão de cílios', cat: 'Cursos', cidade: 'Curitiba', uf: 'PR', modal: 'Online', nivel: 'Iniciante', tags: ['lash'] } });
  assert.equal(w.status, 200, JSON.stringify(w.body));
  const ok = await H.until(async () => (await call(B, 'GET', url)).body.total === 1, 3000, 20);
  const ms = Date.now() - t0; assert.ok(ok, 'B continuou com dado velho'); assert.ok(ms < 1500, `B viu a escrita em ${ms} ms`);
});

test('avalanche entre instâncias: 60 pedidos iguais (30 em A, 30 em B) logo após uma escrita = no máximo 2 cálculos no total', { skip: SKIP }, async () => {
  await call(A, 'POST', '/api/listings', { cookie: adminCookie, body: { mod: 'educacao', title: 'Outro curso', desc: 'Curso de design de sobrancelhas', cat: 'Cursos', cidade: 'Curitiba', uf: 'PR', modal: 'Online', nivel: 'Iniciante', tags: [] } });
  const [ma, mb] = [await metrics(A), await metrics(B)];
  const url = '/api/listings?mod=educacao&limit=50';
  const rs = await Promise.all([...Array(30)].flatMap(() => [call(A, 'GET', url), call(B, 'GET', url)]));
  assert.ok(rs.every(r => r.status === 200 && r.body.total === 2));
  const [na, nb] = [await metrics(A), await metrics(B)];
  const miss = (na.cache.miss - ma.cache.miss) + (nb.cache.miss - mb.cache.miss);
  assert.ok(miss >= 1 && miss <= 2, 'cálculos: ' + miss);
  const fromOther = (na.cache.l2 - ma.cache.l2) + (nb.cache.l2 - mb.cache.l2); // resposta calculada por uma instância e servida pela outra
  assert.ok(fromOther >= 1, 'nenhuma instância aproveitou o cálculo da outra (l2=' + fromOther + ')');
});

test('Redis cai com as duas instâncias no ar: nada quebra; ao voltar, o limite global volta', { skip: SKIP }, async () => {
  await H.stopRedis(rproc);
  assert.ok(await H.until(async () => !(await metrics(A)).redis.up && !(await metrics(B)).redis.up, 8000));
  const t0 = Date.now();
  for (const i of [A, B]) { assert.equal((await call(i, 'GET', '/api/pros')).status, 200); assert.equal((await call(i, 'GET', '/api/listings?mod=educacao')).status, 200); }
  assert.equal((await call(A, 'POST', '/api/listings', { cookie: adminCookie, body: { mod: 'educacao', title: 'Curso sem Redis', desc: 'Escrita com Redis fora do ar', cat: 'Cursos', cidade: 'Curitiba', uf: 'PR', modal: 'Online', nivel: 'Iniciante', tags: [] } })).status, 200, 'escrita funciona');
  assert.ok(Date.now() - t0 < 3000, 'sem lentidão: ' + (Date.now() - t0) + ' ms');
  const seen = []; for (let i = 0; i < 9; i++) seen.push((await login(A, '8.8.8.8', 'solo@x.com')).status);
  assert.equal(seen[7], 401); assert.equal(seen[8], 429, 'limite local continua protegendo cada instância');
  rproc = await H.startRedis(rport);
  assert.ok(await H.until(async () => (await metrics(A)).redis.up && (await metrics(B)).redis.up, 15000), 'ambas reconectaram');
  const seen2 = []; for (let i = 0; i < 9; i++) seen2.push((await login(i % 2 ? B : A, '9.9.9.9', 'volta@x.com')).status);
  assert.equal(seen2[8], 429, 'limite global de novo: ' + JSON.stringify(seen2));
  const w = await call(B, 'GET', '/api/listings?mod=educacao'); assert.equal(w.body.total, 3, 'dados do período sem Redis aparecem');
});
