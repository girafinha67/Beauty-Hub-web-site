'use strict';
/* Driver SQLite (padrão). Mesmo comportamento de antes, agora com a interface assíncrona comum.
   Transações: uma de cada vez (BEGIN IMMEDIATE); consultas de outras requisições esperam a transação aberta terminar,
   para nunca entrarem por engano dentro dela (há uma única conexão). */
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const cfg = require('./config');
const stats = require('./dbstats');
const { DDL } = require('./schema-sqlite');

let db = null;
const cache = new Map();
/* Cache de consultas preparadas com teto: SQL com texto variável não pode crescer sem limite. */
const st = sql => { let s = cache.get(sql); if (!s) { if (cache.size >= 400) cache.clear(); s = db.prepare(sql); cache.set(sql, s); } return s; };
const timed = (sql, fn) => { const t = process.hrtime.bigint(); try { return fn(); } catch (e) { stats.fail(); throw e; } finally { stats.observe(sql, Number(process.hrtime.bigint() - t) / 1e6); } };
const get = (sql, p) => timed(sql, () => st(sql).get(...p));
const list = (sql, p) => timed(sql, () => st(sql).all(...p).map(r => ({ ...r })));
const exec = (sql, p) => timed(sql, () => { const r = st(sql).run(...p); return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) }; });

/* Uma conexão só: enquanto há transação aberta (busy), nenhuma outra consulta pode rodar nela.
   O teste de "busy" e a execução acontecem no MESMO turno síncrono (guarded), senão uma transação poderia começar entre os dois
   e a consulta de outra requisição entraria nela por engano (e seria desfeita junto num ROLLBACK). */
let busy = null;
const TX_MAX_MS = Math.max(1000, +process.env.DB_TX_TIMEOUT_MS || 20000);
const guarded = async f => { while (busy) await busy; return f(); };
/* Cada transação recebe o seu próprio contexto; ao terminar (ou estourar o tempo) ele é encerrado e qualquer uso tardio falha,
   em vez de escrever fora da transação. */
function mkCtx() {
  let alive = true;
  const chk = () => { if (!alive) throw new Error('transação já encerrada'); };
  return {
    end: () => { alive = false; },
    one: async (sql, ...p) => { chk(); return get(sql, p); },
    all: async (sql, ...p) => { chk(); return list(sql, p); },
    run: async (sql, ...p) => { chk(); return exec(sql, p); },
    lock: async () => {} // BEGIN IMMEDIATE já serializa as escritas
  };
}

async function init() {
  fs.mkdirSync(path.join(cfg.dataDir, 'uploads'), { recursive: true });
  db = new DatabaseSync(process.env.DB_FILE || path.join(cfg.dataDir, 'beautyhub.db'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=8000; PRAGMA cache_size=-65536; PRAGMA temp_store=MEMORY; PRAGMA mmap_size=268435456;');
  db.exec(DDL);
  ['CREATE INDEX IF NOT EXISTS sessions_acc ON sessions(account_id)', 'CREATE INDEX IF NOT EXISTS sessions_exp ON sessions(expires_at)',
    'CREATE INDEX IF NOT EXISTS setups_done ON setups(done)', 'CREATE INDEX IF NOT EXISTS reviews_pro ON reviews(pro_id, status)',
    'CREATE INDEX IF NOT EXISTS posts_photo ON posts(account_id, photo)', 'CREATE INDEX IF NOT EXISTS photos_acc ON photos(account_id)',
    'CREATE INDEX IF NOT EXISTS fav_acc ON favorites(account_id)',
    'CREATE INDEX IF NOT EXISTS interests_listing ON interests(listing_id)', 'CREATE INDEX IF NOT EXISTS follows_pro ON follows(pro_id)',
    'CREATE INDEX IF NOT EXISTS conv_b ON conversations(b_id, last_at)', 'CREATE INDEX IF NOT EXISTS conv_a ON conversations(a_id, last_at)',
    'CREATE INDEX IF NOT EXISTS msg_unread ON messages(conv_id, sender_id, read_at)', 'CREATE INDEX IF NOT EXISTS replies_thread ON replies(thread_id)',
    'CREATE INDEX IF NOT EXISTS listings_owner ON listings(owner_id)', 'CREATE INDEX IF NOT EXISTS listings_vis ON listings(mod, status, hidden)',
    'CREATE INDEX IF NOT EXISTS gm_acc ON group_members(account_id)', 'CREATE INDEX IF NOT EXISTS appt_status_date ON appointments(status, date)',
    'CREATE INDEX IF NOT EXISTS reg_status ON registrations(status)', 'CREATE INDEX IF NOT EXISTS payments_reg ON payments(registration_id)',
    /* e-mail e nome de grupo sem diferenciar maiúsculas: o código compara com lower(), igual ao PostgreSQL */
    'CREATE UNIQUE INDEX IF NOT EXISTS accounts_email_lower ON accounts(lower(email))', 'CREATE UNIQUE INDEX IF NOT EXISTS groups_name_lower ON groups(lower(name))'
  ].forEach(q => { try { db.exec(q); } catch (e) { console.error('[indice]', e.message); } });
  if (!db.prepare('PRAGMA table_info(setups)').all().some(c => c.name === 'banner')) db.exec("ALTER TABLE setups ADD COLUMN banner TEXT NOT NULL DEFAULT ''");
  /* portfólio ligado ao serviço (igual à migração 005 do PostgreSQL) */
  if (!db.prepare('PRAGMA table_info(photos)').all().some(c => c.name === 'service_id')) db.exec('ALTER TABLE photos ADD COLUMN service_id INTEGER NOT NULL DEFAULT 0');
  /* seguidores (igual à migração 003 do PostgreSQL) */
  if (!db.prepare('PRAGMA table_info(follows)').all().some(c => c.name === 'created_at')) db.exec("ALTER TABLE follows ADD COLUMN created_at TEXT NOT NULL DEFAULT ''");
  db.exec('CREATE TABLE IF NOT EXISTS follow_notes(account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, pro_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, at TEXT NOT NULL, PRIMARY KEY(account_id, pro_id))');
  db.exec('CREATE INDEX IF NOT EXISTS follows_acc ON follows(account_id)');
  db.exec("DELETE FROM notifications WHERE kind='follow' AND id NOT IN (SELECT MIN(id) FROM notifications WHERE kind='follow' GROUP BY account_id, text)");
  /* v3.0.0 (igual à migração 006 do PostgreSQL): remarcação, resposta às avaliações e anúncio pausado */
  const addCol = (t, c, def) => { if (!db.prepare(`PRAGMA table_info(${t})`).all().some(x => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
  addCol('appointments', 'reschedules', 'INTEGER NOT NULL DEFAULT 0');
  addCol('reviews', 'reply_text', "TEXT NOT NULL DEFAULT ''");
  addCol('reviews', 'reply_at', "TEXT NOT NULL DEFAULT ''");
  addCol('listings', 'paused', 'INTEGER NOT NULL DEFAULT 0');
  for (const t of ['posts', 'threads', 'replies', 'messages']) addCol(t, 'mod_hidden', 'INTEGER NOT NULL DEFAULT 0'); // v3.1.0 (migração 007)
  db.exec('CREATE TABLE IF NOT EXISTS job_marks(key TEXT PRIMARY KEY, at TEXT NOT NULL)');
}

async function tx(fn) {
  while (busy) await busy;
  let done; busy = new Promise(r => { done = r; });
  const release = () => { busy = null; done(); };
  try { db.exec('BEGIN IMMEDIATE'); } catch (e) { release(); throw e; } // antes ficava fora do try: se o BEGIN falhasse, o banco travava para sempre
  const c = mkCtx(); let timer;
  try {
    const work = Promise.resolve().then(() => fn(c)); work.catch(() => {});
    const r = await Promise.race([work, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('A transação demorou demais e foi desfeita.')), TX_MAX_MS); })]);
    c.end(); db.exec('COMMIT'); return r;
  } catch (e) { c.end(); try { db.exec('ROLLBACK'); } catch { /* já desfeito */ } throw e; }
  finally { clearTimeout(timer); release(); }
}
/* Acesso exclusivo para o que não pode rodar dentro de transação nem junto dela (VACUUM INTO, checkpoint). */
async function exclusive(fn) {
  while (busy) await busy;
  let done; busy = new Promise(r => { done = r; });
  try { return await fn(db); } finally { busy = null; done(); }
}

module.exports = {
  name: 'sqlite', init, tx,
  one: (sql, ...p) => guarded(() => get(sql, p)),
  all: (sql, ...p) => guarded(() => list(sql, p)),
  run: (sql, ...p) => guarded(() => exec(sql, p)),
  exclusive,
  raw: () => db, stmtCacheSize: () => cache.size,
  stats: () => ({ driver: 'sqlite', ...stats.s }),
  close: async () => { try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); db.close(); } catch { /* já fechado */ } }
};
