'use strict';
/* Contadores de consultas e registro de consultas lentas. O texto do SQL tem só marcadores (?), nunca valores: não há dados pessoais nos logs. */
const cfg = require('./config');
const metrics = require('./metrics');
const s = { queries: 0, slow: 0, errors: 0, maxMs: 0 };
function observe(sql, ms) {
  s.queries++; if (ms > s.maxMs) s.maxMs = ms;
  if (ms >= cfg.slowQueryMs) { s.slow++; metrics.log('warn', 'consulta_lenta', { ms: Math.round(ms), sql: String(sql).replace(/\s+/g, ' ').slice(0, 140) }); }
}
const fail = () => { s.errors++; };
module.exports = { s, observe, fail };
