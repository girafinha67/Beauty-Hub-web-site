'use strict';
/* Migrações do PostgreSQL: migrations/pg/NNN_nome.up.sql (e .down.sql). Cada uma roda em transação, uma vez, com trava
   consultiva para várias instâncias subindo juntas. O que já foi aplicado fica em schema_migrations. */
const fs = require('node:fs');
const path = require('node:path');
const DIR = path.join(__dirname, '..', 'migrations', 'pg');
const LOCK = 727001;

const files = kind => fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => f.endsWith('.' + kind + '.sql')).sort() : [];
const version = f => f.split('.')[0];

/* A trava é "xact" (vale só dentro de cada transação), não de sessão: assim funciona também atrás de pooler em modo transação (Supabase :6543, PgBouncer). */
async function inTx(c, fn) {
  await c.query('BEGIN');
  try { await c.query('SELECT pg_advisory_xact_lock($1)', [LOCK]); const r = await fn(); await c.query('COMMIT'); return r; }
  catch (e) { try { await c.query('ROLLBACK'); } catch { /* conexão encerrada */ } throw e; }
}
async function withLock(pool, fn) {
  const c = await pool.connect();
  try {
    await inTx(c, () => c.query('CREATE TABLE IF NOT EXISTS schema_migrations(version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)'));
    return await fn(c);
  } finally { c.release(); }
}
const applied = async c => (await c.query('SELECT version FROM schema_migrations ORDER BY version')).rows.map(r => r.version);

async function up(pool, log = () => {}) {
  return withLock(pool, async c => {
    const ran = [];
    for (const f of files('up')) {
      const v = version(f);
      try {
        const did = await inTx(c, async () => { // reconfere já com a trava: outra instância pode ter aplicado enquanto esperávamos
          if ((await c.query('SELECT 1 FROM schema_migrations WHERE version=$1', [v])).rowCount) return false;
          await c.query(fs.readFileSync(path.join(DIR, f), 'utf8'));
          await c.query('INSERT INTO schema_migrations(version, applied_at) VALUES($1,$2)', [v, new Date().toISOString()]);
          return true;
        });
        if (did) { ran.push(v); log('migração aplicada: ' + v); }
      } catch (e) { throw new Error(`migração ${v} falhou: ${e.message}`); }
    }
    return ran;
  });
}
/* Desfaz as últimas `steps` migrações. DESTRUTIVO (apaga tabelas). O chamador exige confirmação explícita. */
async function down(pool, steps = 1, log = () => {}) {
  return withLock(pool, async c => {
    const done = await applied(c), undone = [];
    for (const v of done.slice(-steps).reverse()) {
      const f = files('down').find(x => version(x) === v);
      if (!f) throw new Error(`não existe .down.sql para ${v}`);
      try { await inTx(c, async () => { await c.query(fs.readFileSync(path.join(DIR, f), 'utf8')); await c.query('DELETE FROM schema_migrations WHERE version=$1', [v]); }); }
      catch (e) { throw new Error(`reversão ${v} falhou: ${e.message}`); }
      undone.push(v); log('migração revertida: ' + v);
    }
    return undone;
  });
}
async function status(pool) {
  return withLock(pool, async c => { const done = await applied(c); return { applied: done, pending: files('up').map(version).filter(v => !done.includes(v)) }; });
}
module.exports = { up, down, status };
