'use strict';
/* Teste de carga progressivo com autocannon. SÓ contra staging/infra isolada: exige --target e LOADTEST_CONFIRM=sim, e recusa hosts em LOADTEST_BLOCK (produção).
     LOADTEST_CONFIRM=sim node loadtest/run.js --target https://staging.exemplo.com --stages 100,500,1000 --duration 30 [--metrics-token T] [--out loadtest/relatorios]
   Cada etapa roda a MISTURA de operações reais abaixo em paralelo (proporção = nº de conexões). Gera relatório .json e .md com latência p50/p95/p99, vazão, erros
   e, se houver --metrics-token, um retrato de CPU/memória/pool do banco/Redis de cada instância (via /metrics) antes e depois.
   Uma máquina só NÃO gera 10.000 conexões com confiança: use várias máquinas geradoras (cada uma com parte das conexões) e some os relatórios. */
const fs = require('node:fs');
const path = require('node:path');
let autocannon; // carregado depois da trava de segurança
/* Do mesmo IP o limite por IP (padrão 900 leituras/min) barra o teste com 429. No STAGING suba RATE_LIMIT_READ/RATE_LIMIT_WRITE; ou use geradores em IPs diferentes. Nunca em produção. */

const a = process.argv.slice(2), opt = (n, d) => { const i = a.indexOf('--' + n); return i >= 0 ? a[i + 1] : d; };
const target = (opt('target', '') || '').replace(/\/+$/, ''), stages = opt('stages', '100,500,1000,2500,5000,10000').split(',').map(Number), duration = +opt('duration', 30);
const out = opt('out', path.join(__dirname, 'relatorios')), token = opt('metrics-token', process.env.METRICS_TOKEN || '');
const MIX = [ // [nome, peso, método, caminho, autenticada]
  ['listar profissionais', 25, 'GET', '/api/pros', false], ['buscar com termo', 10, 'GET', '/api/pros?q=lash@RAND', false], ['perfil de profissional', 20, 'GET', '/api/pros/p@ID', false],
  ['anúncios', 10, 'GET', '/api/listings?mod=educacao', false], ['rede/comunidade', 5, 'GET', '/api/network', false], ['sessão (/api/me)', 15, 'GET', '/api/me', true], ['contadores', 15, 'GET', '/api/counters', true]];

function guard() {
  if (!target) throw new Error('Informe --target https://seu-staging');
  if (process.env.LOADTEST_CONFIRM !== 'sim') throw new Error('Isto gera carga pesada. Confirme que o alvo é STAGING/infra isolada e autorizada: LOADTEST_CONFIRM=sim');
  const host = new URL(target).host.toLowerCase();
  for (const b of (process.env.LOADTEST_BLOCK || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)) if (host === b || host.endsWith('.' + b)) throw new Error(`${host} está em LOADTEST_BLOCK (produção). Recusado.`);
  if (!/staging|stage|homolog|teste|test|localhost|127\.0\.0\.1/i.test(host) && process.env.LOADTEST_ALLOW_ANY_HOST !== 'sim') throw new Error(`O host "${host}" não parece staging (esperado staging/test/homolog no nome). Se for mesmo isolado, defina LOADTEST_ALLOW_ANY_HOST=sim.`);
}
async function scrape() {
  if (!token) return null;
  try { const r = await fetch(target + '/metrics', { headers: { Authorization: 'Bearer ' + token } }); if (!r.ok) return null; const t = await r.text(), pick = n => { const m = new RegExp('^' + n + '\\{[^}]*\\} (\\S+)$', 'm').exec(t); return m ? +m[1] : null; };
    return { cpuPct: pick('bh_process_cpu_percent'), rssMB: Math.round(pick('bh_process_resident_memory_bytes') / 1048576), eventLoopMaxMs: (/bh_event_loop_lag_ms\{[^}]*quantile="1"\} (\S+)/.exec(t) || [])[1], dbSlow: pick('bh_db_slow_queries_total'), dbErrors: pick('bh_db_errors_total'), redisUp: pick('bh_redis_up'), s5xx: (/bh_http_requests_total\{[^}]*class="5xx"\} (\S+)/.exec(t) || [])[1] }; } catch { return null; }
}
async function stage(conns) {
  const mix = MIX.filter(m => !m[4] || process.env.LOADTEST_COOKIE); // rotas autenticadas só com cookie de uma conta de TESTE (LOADTEST_COOKIE='bh_sid=...')
  const total = mix.reduce((s, m) => s + m[1], 0), results = [];
  const runs = mix.map(([name, w, method, p, auth]) => {
    const c = Math.max(1, Math.round(conns * w / total));
    return autocannon({ url: target + p.replace(/@(RAND|ID).*/, ''), connections: c, duration, timeout: 20, requests: [{ method, setupRequest: req => {
      if (p.includes('@ID')) req.path = p.replace('@ID', String(1 + (Math.random() * 2000 | 0))); if (p.includes('@RAND')) req.path = p.replace('@RAND', '&x=' + (Math.random() * 1e9 | 0));
      req.headers = { ...(req.headers || {}), 'x-bh': '1', 'accept-encoding': 'gzip', ...(auth && process.env.LOADTEST_COOKIE ? { cookie: process.env.LOADTEST_COOKIE } : {}) }; return req; } }] }).then(r => results.push({ name, conns: c, r }));
  });
  await Promise.all(runs);
  const agg = { conns, rps: 0, requests: 0, ok2xx: 0, non2xx: 0, errors: 0, timeouts: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  for (const { r } of results) { agg.rps += r.requests.average; agg.requests += r.requests.total; agg.ok2xx += r['2xx']; agg.non2xx += r.non2xx; agg.errors += r.errors; agg.timeouts += r.timeouts; agg.p50 = Math.max(agg.p50, r.latency.p50); agg.p95 = Math.max(agg.p95, r.latency.p97_5); agg.p99 = Math.max(agg.p99, r.latency.p99); agg.max = Math.max(agg.max, r.latency.max); }
  agg.errorPct = agg.requests ? +(100 * (agg.non2xx + agg.errors) / agg.requests).toFixed(2) : 0; agg.rps = Math.round(agg.rps);
  return { agg, detail: results.map(({ name, conns: c, r }) => ({ name, conns: c, rps: Math.round(r.requests.average), p50: r.latency.p50, p97_5: r.latency.p97_5, p99: r.latency.p99, max: r.latency.max, non2xx: r.non2xx, errors: r.errors, timeouts: r.timeouts })) };
}
(async () => {
  guard(); autocannon = require('autocannon'); fs.mkdirSync(out, { recursive: true });
  const rep = { target, startedAt: new Date().toISOString(), duration, note: 'p95 aqui = percentil 97,5 do autocannon (maior valor entre as operações); p50/p99 idem. Resultado vale só para este alvo, este gerador e este momento.', stages: [] };
  for (const c of stages) {
    console.log(`\n=== ${c} conexões simultâneas por ${duration}s ===`);
    const before = await scrape(), s = await stage(c), after = await scrape(); rep.stages.push({ ...s, serverBefore: before, serverAfter: after });
    console.log(`  req/s ${s.agg.rps} | p50 ${s.agg.p50}ms p95 ${s.agg.p95}ms p99 ${s.agg.p99}ms | erros ${s.agg.errorPct}% (${s.agg.non2xx} não-2xx, ${s.agg.errors} falhas, ${s.agg.timeouts} timeouts)`);
    if (s.agg.errorPct > 5) { console.log('  Parando a rampa: mais de 5% de erro. Não suba a carga sem entender o motivo.'); break; }
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-'); fs.writeFileSync(path.join(out, `carga-${stamp}.json`), JSON.stringify(rep, null, 2));
  const md = [`# Relatório de carga — ${rep.startedAt}`, `Alvo: ${target} | ${duration}s por etapa`, '', '| Conexões | req/s | p50 ms | p95 ms | p99 ms | Erros % | CPU % (depois) | Mem MB (depois) |', '|---|---|---|---|---|---|---|---|',
    ...rep.stages.map(s => `| ${s.agg.conns} | ${s.agg.rps} | ${s.agg.p50} | ${s.agg.p95} | ${s.agg.p99} | ${s.agg.errorPct} | ${s.serverAfter ? s.serverAfter.cpuPct : '-'} | ${s.serverAfter ? s.serverAfter.rssMB : '-'} |`), '', `> ${rep.note}`, '> Não declare capacidade sem repetir o teste, em mais de um horário, com geradores de carga suficientes e com os limites do banco/Redis/instâncias observados.'].join('\n');
  fs.writeFileSync(path.join(out, `carga-${stamp}.md`), md + '\n'); console.log('\nRelatórios em ' + out);
})().catch(e => { console.error('ERRO:', e.message); process.exit(1); });
