'use strict';
/* Driver PostgreSQL (usado quando DATABASE_URL está definida). `pg` é carregado só aqui: sem DATABASE_URL o projeto roda sem ele.
   O código da aplicação escreve SQL com "?"; aqui vira $1, $2... e INSERT em tabelas com coluna id devolve o id (lastInsertRowid). */
const cfg = require('./config');
const stats = require('./dbstats');
const metrics = require('./metrics');
const migrate = require('./migrate');

const ID_TABLES = new Set(['accounts', 'services', 'photos', 'registrations', 'payments', 'listings', 'appointments', 'reviews', 'conversations', 'messages', 'notifications', 'groups', 'threads', 'posts', 'replies', 'reports', 'mod_cases', 'mod_events', 'mod_sanctions', 'mod_appeals']);
let pool = null;

const TR = new Map();
function translate(sql) {
  let t = TR.get(sql); if (t) return t;
  let out = '', n = 0, q = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (q) { out += ch; if (ch === q) q = ''; continue; }
    if (ch === "'" || ch === '"') { q = ch; out += ch; continue; }
    if (ch === '?') { out += '$' + (++n); continue; }
    out += ch;
  }
  const m = /^\s*insert\s+into\s+"?(\w+)"?/i.exec(out);
  if (m && ID_TABLES.has(m[1]) && !/\breturning\b/i.test(out)) out += ' RETURNING id';
  t = { sql: out, n }; if (TR.size > 600) TR.clear(); TR.set(sql, t); return t;
}
/* Erros de conexão (banco reiniciou, conexão ociosa derrubada, rede) — não de SQL. */
const TRANSIENT = new Set(['ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', '57P01', '57P02', '57P03', '08000', '08001', '08003', '08004', '08006', '53300']);
const isTransient = e => !!e && (TRANSIENT.has(e.code) || /Connection terminated|timeout exceeded when trying to connect|Client has encountered a connection error|server closed the connection/i.test(String(e.message)));
/* Falhou ANTES de a consulta sair (não conseguiu nem conectar): repetir é seguro até para escrita. */
const neverSent = e => !!e && (['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', '57P03', '53300'].includes(e.code) || /timeout exceeded when trying to connect/i.test(String(e.message)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function q(c, sql, p) {
  const t = translate(sql), t0 = process.hrtime.bigint();
  if (p.length !== t.n) throw new Error(`consulta com ${t.n} parâmetros recebeu ${p.length}: ${sql.slice(0, 80)}`);
  try { return await c.query(t.sql, p); }
  catch (e) { stats.fail(); throw e; }
  finally { stats.observe(sql, Number(process.hrtime.bigint() - t0) / 1e6); }
}
const api = c => ({
  one: async (sql, ...p) => (await q(c, sql, p)).rows[0],
  all: async (sql, ...p) => (await q(c, sql, p)).rows,
  run: async (sql, ...p) => { const r = await q(c, sql, p); return { changes: r.rowCount, lastInsertRowid: r.rows && r.rows[0] ? r.rows[0].id : undefined }; }
});

async function init() {
  let pg;
  try { pg = require('pg'); } catch { throw new Error('DATABASE_URL está definida, mas o pacote "pg" não está instalado. Rode: npm install'); }
  pg.types.setTypeParser(20, v => Number(v));      // bigint (ids, contagens, milissegundos) vira número
  pg.types.setTypeParser(1700, v => parseFloat(v)); // numeric (AVG etc.)
  const ssl = cfg.pgSsl === 'require' ? { rejectUnauthorized: false } : cfg.pgSsl === 'verify' ? { rejectUnauthorized: true } : cfg.pgSsl === 'disable' ? false : undefined;
  pool = new pg.Pool({
    connectionString: cfg.databaseUrl, max: cfg.pgPoolMax, idleTimeoutMillis: 30000, connectionTimeoutMillis: 8000, keepAlive: true, keepAliveInitialDelayMillis: 10000,
    statement_timeout: cfg.pgStatementMs, idle_in_transaction_session_timeout: 20000, application_name: 'beautyhub', ...(ssl !== undefined ? { ssl } : {})
  });
  pool.on('error', e => metrics.log('error', 'pg_pool', { err: String(e.message).slice(0, 200) }));
  pool.on('connect', c => c.on('error', e => metrics.log('warn', 'pg_client', { err: String(e.message).slice(0, 200) })));
  for (let n = 1; ; n++) { // o banco pode ainda estar acordando (hospedagem gratuita, reinício): espera um pouco antes de desistir
    try { await pool.query('SELECT 1'); break; }
    catch (e) { if (n >= 6 || !isTransient(e)) throw e; metrics.log('warn', 'pg_aguardando_banco', { tentativa: n, err: String(e.message).slice(0, 120) }); await sleep(1000 * n); }
  }
  if (cfg.autoMigrate) await migrate.up(pool, m => metrics.log('info', 'migracao', { m }));
  else { const s = await migrate.status(pool); if (s.pending.length) throw new Error('Há migrações pendentes (' + s.pending.join(', ') + '). Rode: node scripts/db-migrate.js up'); }
}
async function tx(fn) {
  let c;
  for (let n = 0; ; n++) {
    try { c = await pool.connect(); break; }
    catch (e) { if (n >= 2 || !isTransient(e)) throw e; await sleep(150 * (n + 1)); }
  }
  let broken = false;
  try {
    await c.query('BEGIN');
    const t = { ...api(c), lock: async key => { await c.query('SELECT pg_advisory_xact_lock($1)', [key]); } };
    const r = await fn(t); await c.query('COMMIT'); return r;
  } catch (e) { broken = isTransient(e); try { await c.query('ROLLBACK'); } catch { broken = true; /* conexão já caiu */ } throw e; }
  finally { c.release(broken ? true : undefined); } // conexão quebrada é descartada, não volta para o pool
}
/* Consulta fora de transação: se a conexão caiu, tenta de novo (até 3 vezes). Leituras sempre; escritas só quando nada chegou a ser enviado. */
const withRetry = (kind, args) => (async () => {
  const write = kind === 'run';
  for (let n = 0; ; n++) {
    try { return await api(pool)[kind](...args); }
    catch (e) {
      if (n >= 2 || !(write ? neverSent(e) : isTransient(e))) throw e;
      metrics.log('warn', 'pg_retry', { n: n + 1, err: String(e.message).slice(0, 120) });
      await sleep(150 * (n + 1) + Math.random() * 150);
    }
  }
})();
module.exports = {
  name: 'postgres', init, tx,
  one: (...a) => withRetry('one', a), all: (...a) => withRetry('all', a), run: (...a) => withRetry('run', a),
  raw: () => pool, stmtCacheSize: () => TR.size,
  stats: () => ({ driver: 'postgres', ...stats.s, pool: { total: pool ? pool.totalCount : 0, idle: pool ? pool.idleCount : 0, waiting: pool ? pool.waitingCount : 0, max: cfg.pgPoolMax } }),
  close: async () => { if (pool) { const p = pool; pool = null; await p.end(); } },
  translate
};
