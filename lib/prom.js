'use strict';
/* Métricas no formato de texto do Prometheus (https://prometheus.io/docs/instrumenting/exposition_formats/). Por instância (rótulo instance="<id>"):
   o coletor (Prometheus/Grafana Agent/Datadog) raspa cada instância e agrega. Latência: janela das últimas ~4000 requisições; contadores desde o início do processo. */
const metrics = require('./metrics');

const esc = v => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
function render() {
  const s = metrics.snapshot(), inst = metrics.INSTANCE, out = [], seen = new Set();
  const m = (name, type, help, samples) => {
    if (!seen.has(name)) { seen.add(name); out.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`); }
    for (const [labels, v] of samples) if (Number.isFinite(+v)) out.push(`${name}{instance="${inst}"${Object.entries(labels || {}).map(([k, x]) => `,${k}="${esc(x)}"`).join('')}} ${+v}`);
  };
  const db = (() => { try { return require('./db').stats(); } catch { return {}; } })(), rd = require('./redis').stats(), rc = require('./rcache').stats(), st = require('./storage').stats(), hs = require('./security').hashStats();
  m('bh_up', 'gauge', 'Processo no ar.', [[{}, 1]]);
  m('bh_uptime_seconds', 'gauge', 'Segundos desde o início do processo.', [[{}, s.uptimeSec]]);
  m('bh_draining', 'gauge', '1 quando a instância está em desligamento (readiness em 503).', [[{}, s.draining ? 1 : 0]]);
  m('bh_http_requests_total', 'counter', 'Requisições por classe de resposta.', [[{ class: '2xx' }, s.requests.ok], [{ class: '4xx' }, s.requests.client4xx - s.requests.rateLimited429], [{ class: '429' }, s.requests.rateLimited429], [{ class: '5xx' }, s.requests.server5xx]]);
  m('bh_http_requests_per_second', 'gauge', 'Requisições por segundo na última janela de 10 s.', [[{}, s.requests.perSecLast10s]]);
  m('bh_http_request_duration_ms', 'gauge', 'Latência das últimas ~4000 requisições (ms).', [[{ quantile: '0.5' }, s.latencyMs.p50], [{ quantile: '0.95' }, s.latencyMs.p95], [{ quantile: '0.99' }, s.latencyMs.p99], [{ quantile: '1' }, s.latencyMs.max], [{ quantile: 'avg' }, s.latencyMs.avg]]);
  m('bh_event_loop_lag_ms', 'gauge', 'Atraso do event loop (ms).', [[{ quantile: '0.5' }, s.eventLoopLagMs.p50], [{ quantile: '0.99' }, s.eventLoopLagMs.p99], [{ quantile: '1' }, s.eventLoopLagMs.max]]);
  m('bh_process_cpu_percent', 'gauge', 'Uso de CPU do processo na última janela (% de um núcleo).', [[{}, s.cpuPct]]);
  m('bh_process_resident_memory_bytes', 'gauge', 'Memória residente.', [[{}, s.memoryMB.rss * 1048576]]);
  m('bh_process_heap_used_bytes', 'gauge', 'Heap do V8 em uso.', [[{}, s.memoryMB.heapUsed * 1048576]]);
  m('bh_upload_failures_total', 'counter', 'Uploads de imagem que falharam (resposta 4xx/5xx).', [[{}, s.uploadFailures]]);
  const rs = metrics.routeStats();
  m('bh_route_requests_total', 'counter', 'Requisições por rota-padrão.', rs.map(r => [{ method: r.method, route: r.route }, r.n]));
  m('bh_route_duration_ms_sum', 'counter', 'Soma da duração (ms) por rota-padrão (divida pelo total para a média).', rs.map(r => [{ method: r.method, route: r.route }, r.ms]));
  m('bh_route_errors_total', 'counter', 'Respostas 5xx por rota-padrão.', rs.map(r => [{ method: r.method, route: r.route }, r.err]));
  m('bh_db_queries_total', 'counter', 'Consultas ao banco.', [[{ driver: db.driver || '?' }, db.queries]]);
  m('bh_db_slow_queries_total', 'counter', 'Consultas acima de SLOW_QUERY_MS.', [[{}, db.slow]]);
  m('bh_db_errors_total', 'counter', 'Consultas que falharam.', [[{}, db.errors]]);
  if (db.pool) m('bh_db_pool_connections', 'gauge', 'Conexões do pool do PostgreSQL desta instância.', [[{ state: 'total' }, db.pool.total], [{ state: 'idle' }, db.pool.idle], [{ state: 'waiting' }, db.pool.waiting], [{ state: 'max' }, db.pool.max]]);
  m('bh_redis_enabled', 'gauge', '1 se REDIS_URL está configurada.', [[{}, rd.enabled ? 1 : 0]]);
  m('bh_redis_up', 'gauge', '1 se o Redis está respondendo.', [[{}, rd.up ? 1 : 0]]);
  m('bh_redis_errors_total', 'counter', 'Comandos Redis que falharam.', [[{}, rd.errors]]);
  m('bh_redis_fallbacks_total', 'counter', 'Vezes em que o modo local foi usado por o Redis estar indisponível.', [[{}, rd.fallbacks]]);
  m('bh_rate_limit_checks_total', 'counter', 'Verificações de limite de acesso por onde foram contadas.', [[{ backend: 'redis' }, rd.rateRedis], [{ backend: 'local' }, rd.rateLocal]]);
  m('bh_cache_hits_total', 'counter', 'Respostas públicas servidas do cache.', [[{ layer: 'memory' }, rc.l1], [{ layer: 'redis' }, rc.l2]]);
  m('bh_cache_misses_total', 'counter', 'Respostas públicas calculadas (cache vazio).', [[{}, rc.miss]]);
  m('bh_cache_coalesced_total', 'counter', 'Pedidos idênticos juntados em um só cálculo.', [[{}, rc.coalesced]]);
  m('bh_storage_operations_total', 'counter', 'Operações de armazenamento de imagens.', [[{ driver: st.driver, op: 'put', result: 'ok' }, st.puts], [{ driver: st.driver, op: 'put', result: 'fail' }, st.putFail], [{ driver: st.driver, op: 'get', result: 'ok' }, st.gets], [{ driver: st.driver, op: 'get', result: 'fail' }, st.getFail], [{ driver: st.driver, op: 'delete', result: 'ok' }, st.deletes - st.deleteFail], [{ driver: st.driver, op: 'delete', result: 'fail' }, st.deleteFail]]);
  m('bh_password_hash_active', 'gauge', 'Hashes de senha em andamento.', [[{}, hs.active]]);
  m('bh_password_hash_queued', 'gauge', 'Hashes de senha esperando vaga.', [[{}, hs.queued]]);
  m('bh_password_hash_rejected_total', 'counter', 'Hashes recusados (503) por fila cheia.', [[{}, hs.rejected]]);
  return out.join('\n') + '\n';
}
module.exports = { render };
