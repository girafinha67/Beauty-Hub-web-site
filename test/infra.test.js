'use strict';
/* helpers primeiro: ele define um DATA_DIR temporário ANTES de a configuração ser lida (senão os testes gravariam em data/ do projeto). */
require('./helpers');
/* Infraestrutura: desligamento gracioso (processo de verdade), ID de requisição e métricas no formato Prometheus. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const net = require('node:net');
const { boot, CPF } = require('./helpers');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
async function start(env) {
  const port = await freePort(), out = [], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bhi-'));
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PORT: String(port), DATA_DIR: dir, DATABASE_URL: '', REDIS_URL: '', ...env } });
  p.stdout.on('data', d => out.push(String(d))); p.stderr.on('data', d => out.push(String(d)));
  const exited = new Promise(res => p.on('exit', (code, sig) => res({ code, sig, at: Date.now() })));
  const base = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 80; i++) { try { if ((await fetch(base + '/api/health')).ok) return { p, base, port, out, exited }; } catch { await sleep(100); } }
  p.kill(); throw new Error('servidor não subiu: ' + out.join('').slice(-300));
}
const get = async (base, u, h) => { const r = await fetch(base + u, { headers: { 'X-BH': '1', ...h } }); return { status: r.status, headers: r.headers, text: await r.text() }; };
/* requisição lenta: manda metade do corpo agora e o resto quando eu mandar */
function slowLogin(port) {
  return new Promise(res => {
    const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/auth/login', agent: false, headers: { 'X-BH': '1', 'Content-Type': 'application/json', 'Content-Length': 45 } }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => finish({ status: r.statusCode, connection: r.headers.connection, body: b })); });
    let finish; const done = new Promise(r => { finish = r; });
    req.on('error', e => finish({ error: e.code || e.message }));
    req.write('{"email":"alguem@x.com",'); // 24 bytes
    res({ done, end: () => req.end('"senha":"errada@123"}'), req }); // + 21 bytes = 45
  });
}

test('desligamento gracioso: pronto vira 503 na hora, a requisição em andamento termina depois do listener fechar, e o processo sai com código 0', async () => {
  const S = await start({ DRAIN_DELAY_MS: '400', SHUTDOWN_TIMEOUT_MS: '6000' });
  try {
    assert.equal((await get(S.base, '/api/ready')).status, 200);
    const slow = await slowLogin(S.port); await sleep(150);
    const t0 = Date.now(); S.p.kill('SIGTERM');
    await sleep(80);
    const rd = await get(S.base, '/api/ready'); assert.equal(rd.status, 503, 'o balanceador vê a instância fora de rotação'); assert.equal(rd.headers.get('connection'), 'close');
    assert.equal((await get(S.base, '/api/health')).status, 200, 'durante a drenagem ainda atende');
    await sleep(500); // passou do DRAIN_DELAY_MS: o listener fecha
    const refused = await fetch(S.base + '/api/health').then(() => false, () => true); assert.equal(refused, true, 'conexões novas são recusadas depois da drenagem');
    slow.end(); const r = await slow.done;
    assert.equal(r.status, 401, 'a requisição que já estava em andamento foi atendida: ' + JSON.stringify(r)); assert.equal(r.connection, 'close');
    const ex = await S.exited; assert.equal(ex.code, 0, 'saiu limpo'); assert.ok(ex.at - t0 >= 400 && ex.at - t0 < 4000, 'tempo de saída: ' + (ex.at - t0));
    const log = S.out.join(''); assert.match(log, /"msg":"desligando"/); assert.match(log, /"msg":"desligado"/); assert.doesNotMatch(log, /desligamento_forcado/); assert.match(log, /"svc":"beautyhub","inst":"[a-f0-9]{8}"/);
  } finally { S.p.kill('SIGKILL'); }
});

test('desligamento: requisição que nunca termina não prende o processo além de SHUTDOWN_TIMEOUT_MS', async () => {
  const S = await start({ DRAIN_DELAY_MS: '100', SHUTDOWN_TIMEOUT_MS: '1200' });
  try {
    const slow = await slowLogin(S.port); await sleep(100); const t0 = Date.now(); S.p.kill('SIGTERM');
    const ex = await S.exited; assert.equal(ex.code, 0); assert.ok(ex.at - t0 >= 1100 && ex.at - t0 < 3500, 'saiu em ' + (ex.at - t0) + ' ms');
    assert.match(S.out.join(''), /desligamento_forcado/); const r = await slow.done; assert.ok(r.error || r.status === undefined || r.status >= 400, 'a requisição pendurada foi cortada');
  } finally { S.p.kill('SIGKILL'); }
});

test('ID de requisição: devolve X-Request-Id (aproveita o válido, troca o inválido) e o log traz rid e CF-Ray, sem query nem dado pessoal', async () => {
  const S = await start({ SLOW_REQUEST_MS: '0' }); // 0: registra todas as requisições
  try {
    const a = await get(S.base, '/api/pros?q=fulana@segredo.com', { 'X-Request-Id': 'meu-id-de-teste-123', 'CF-Ray': '8abc123def456789-GRU' });
    assert.equal(a.headers.get('x-request-id'), 'meu-id-de-teste-123');
    const b = await get(S.base, '/api/health', { 'X-Request-Id': 'tem espaço e <script>' }); assert.match(b.headers.get('x-request-id'), /^[0-9a-f-]{36}$/, 'inválido é trocado por um UUID');
    const c = await get(S.base, '/api/health'); assert.notEqual(c.headers.get('x-request-id'), b.headers.get('x-request-id'));
    await sleep(100);
    const line = S.out.join('').split('\n').find(l => l.includes('meu-id-de-teste-123')); assert.ok(line, 'achou a linha de log da requisição');
    const j = JSON.parse(line); assert.equal(j.msg, 'requisicao'); assert.equal(j.route, '/api/pros'); assert.equal(j.rid, 'meu-id-de-teste-123'); assert.equal(j.cfRay, '8abc123def456789-GRU'); assert.equal(j.method, 'GET');
    assert.doesNotMatch(S.out.join(''), /segredo\.com|fulana/, 'a busca digitada não vai para o log');
  } finally { S.p.kill('SIGKILL'); }
});

test('/metrics: desligado sem token (404), exige Bearer (401), e o texto é Prometheus válido, por rota-padrão e sem dados pessoais', async () => {
  const cfg = require('../lib/config'), T = await boot(), c = T.client();
  try {
    assert.equal((await get(T.base, '/metrics')).status, 404, 'sem METRICS_TOKEN o endpoint nem existe');
    cfg.metricsToken = 'token-de-metricas-de-teste';
    try {
      assert.equal((await get(T.base, '/metrics')).status, 401); assert.equal((await get(T.base, '/metrics', { Authorization: 'Bearer errado' })).status, 401); assert.equal((await get(T.base, '/metrics', { Authorization: 'Bearer token-de-metricas-de-teste-' })).status, 401, 'tamanho diferente');
      await c.post('/api/auth/signup', { nome: 'Maria Silva', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'encontrar', papel: 'Cliente', doc: CPF[0], email: 'metricas@x.com' });
      await get(T.base, '/api/pros/p123'); await get(T.base, '/api/pros/p456'); await get(T.base, '/api/pros');
      const r = await get(T.base, '/metrics', { Authorization: 'Bearer token-de-metricas-de-teste' });
      assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/plain; version=0\.0\.4/); assert.equal(r.headers.get('cache-control'), 'no-store');
      const lines = r.text.split('\n').filter(Boolean), sample = /^[a-zA-Z_:][a-zA-Z0-9_:]*\{[^{}]*\} -?\d+(\.\d+)?(e[+-]?\d+)?$/, typed = new Map();
      for (const l of lines) { if (l.startsWith('# HELP ')) continue; if (l.startsWith('# TYPE ')) { const [, , n, t] = l.split(' '); assert.ok(!typed.has(n), 'TYPE repetido: ' + n); typed.set(n, t); assert.ok(['gauge', 'counter'].includes(t)); continue; } assert.match(l, sample, 'linha inválida: ' + l); assert.ok(typed.has(l.slice(0, l.indexOf('{'))), 'amostra sem TYPE: ' + l); }
      for (const n of ['bh_up', 'bh_http_requests_total', 'bh_http_request_duration_ms', 'bh_db_queries_total', 'bh_redis_up', 'bh_cache_hits_total', 'bh_storage_operations_total', 'bh_event_loop_lag_ms', 'bh_process_resident_memory_bytes', 'bh_password_hash_active']) assert.ok(typed.has(n), 'falta ' + n);
      assert.match(r.text, /bh_route_requests_total\{instance="[a-f0-9]{8}",method="GET",route="\/api\/pros\/:id"\} 2/, 'duas visitas a perfis diferentes viram UMA série (rota-padrão, sem id)');
      assert.doesNotMatch(r.text, /p123|p456|metricas@x\.com|segredo|token-de-metricas/, 'sem id, e-mail nem token nas métricas');
      const one = n => Number(new RegExp('^' + n + '\\{[^}]*\\} (\\S+)$', 'm').exec(r.text)[1]); assert.ok(one('bh_uptime_seconds') >= 0 && one('bh_up') === 1);
      const before = Number(/bh_http_requests_total\{instance="[^"]+",class="2xx"\} (\d+)/.exec(r.text)[1]);
      const r2 = await get(T.base, '/metrics', { Authorization: 'Bearer token-de-metricas-de-teste' }); assert.ok(Number(/bh_http_requests_total\{instance="[^"]+",class="2xx"\} (\d+)/.exec(r2.text)[1]) >= before, 'contador não diminui');
    } finally { cfg.metricsToken = ''; }
  } finally { T.server.close(); }
});
