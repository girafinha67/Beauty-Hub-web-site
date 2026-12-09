'use strict';
/* Métricas em memória deste processo: latência (p50/p95/p99), requisições, erros, uploads com falha, atraso do event loop, CPU e memória.
   Não guarda IP, e-mail, corpo de requisição nem parâmetros: só o padrão da rota (ex.: /api/pros/:id). Exposto só para admin. */
const { monitorEventLoopDelay } = require('node:perf_hooks');
const loop = monitorEventLoopDelay({ resolution: 20 }); loop.enable();

const INSTANCE = require('node:crypto').randomBytes(4).toString('hex'); // identifica esta instância em logs e métricas
const RING = 4000, ring = new Float64Array(RING); let ri = 0, filled = 0;
const routes = new Map(); // "GET /api/pros" -> { n, err, ms }
const state = { draining: false, started: Date.now() };
const c = { total: 0, s2: 0, s4: 0, s5: 0, s429: 0, uploadFail: 0, bytes: 0 };
let win = { t: Date.now(), n: 0 }, lastWin = 0, cpu0 = process.cpuUsage(), cpuT0 = Date.now(), cpuPct = 0;

function record(method, route, status, ms) {
  c.total++; if (status >= 500) c.s5++; else if (status === 429) { c.s429++; c.s4++; } else if (status >= 400) c.s4++; else c.s2++;
  ring[ri] = ms; ri = (ri + 1) % RING; if (filled < RING) filled++;
  const k = method + ' ' + route; let r = routes.get(k);
  if (!r) { if (routes.size > 200) return; r = { n: 0, err: 0, ms: 0, max: 0 }; routes.set(k, r); }
  r.n++; r.ms += ms; if (ms > r.max) r.max = ms; if (status >= 500) r.err++;
  if (method === 'POST' && status >= 400 && /^\/api\/me\/(photo|banner|gallery|posts)/.test(route)) c.uploadFail++;
  const now = Date.now();
  if (now - win.t >= 10000) { lastWin = win.n / ((now - win.t) / 1000); win = { t: now, n: 0 }; }
  win.n++;
}
const pct = (a, p) => a.length ? +a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(1) : 0;
setInterval(() => { const u = process.cpuUsage(cpu0), dt = (Date.now() - cpuT0) * 1000; cpuPct = +(100 * (u.user + u.system) / dt).toFixed(1); cpu0 = process.cpuUsage(); cpuT0 = Date.now(); loop.reset(); }, 10000).unref();

function snapshot() {
  const a = Array.from(ring.subarray(0, filled)).sort((x, y) => x - y), m = process.memoryUsage();
  return {
    uptimeSec: Math.round(process.uptime()), draining: state.draining,
    requests: { total: c.total, ok: c.s2, client4xx: c.s4, rateLimited429: c.s429, server5xx: c.s5, perSecLast10s: +lastWin.toFixed(1), errorRatePct: c.total ? +(100 * c.s5 / c.total).toFixed(2) : 0 },
    latencyMs: { samples: a.length, avg: a.length ? +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(1) : 0, p50: pct(a, 0.5), p95: pct(a, 0.95), p99: pct(a, 0.99), max: a.length ? +a[a.length - 1].toFixed(1) : 0 },
    eventLoopLagMs: { p50: +(loop.percentile(50) / 1e6).toFixed(1), p99: +(loop.percentile(99) / 1e6).toFixed(1), max: +(loop.max / 1e6).toFixed(1) },
    cpuPct, memoryMB: { rss: Math.round(m.rss / 1048576), heapUsed: Math.round(m.heapUsed / 1048576) },
    uploadFailures: c.uploadFail,
    topRoutes: [...routes].map(([k, r]) => ({ route: k, n: r.n, avgMs: +(r.ms / r.n).toFixed(1), maxMs: +r.max.toFixed(1), errors5xx: r.err })).sort((x, y) => y.n * y.avgMs - x.n * x.avgMs).slice(0, 15)
  };
}
/* Log estruturado (uma linha JSON). Sem dados pessoais. */
const log = (lvl, msg, extra = {}) => console[lvl === 'error' ? 'error' : 'log'](JSON.stringify({ t: new Date().toISOString(), lvl, msg, svc: 'beautyhub', inst: INSTANCE, ...extra }));
const routeStats = () => [...routes].map(([k, r]) => { const i = k.indexOf(' '); return { method: k.slice(0, i), route: k.slice(i + 1), n: r.n, ms: r.ms, err: r.err }; });
module.exports = { record, snapshot, state, log, INSTANCE, routeStats };
