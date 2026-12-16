'use strict';
/* Cópia de dados entre SQLite e PostgreSQL, com conferência. Nunca apaga nem altera a origem.
     node scripts/db-copy.js sqlite-to-pg --sqlite data/beautyhub.db [--dry-run]   copia para o PostgreSQL de DATABASE_URL (que precisa estar vazio)
     node scripts/db-copy.js verify       --sqlite data/beautyhub.db               compara os dois bancos tabela a tabela (só leitura)
     node scripts/db-copy.js pg-to-sqlite --out data/volta.db                      cópia de volta (rollback com os dados novos); o arquivo de saída não pode existir
   Segurança: tudo em UMA transação; antes de confirmar, confere contagem e checksum de cada tabela e só então faz COMMIT.
   --dry-run faz a cópia inteira e a conferência e desfaz no fim (o esquema precisa estar aplicado: node scripts/db-migrate.js up). */
const fs = require('node:fs');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const cfg = require('../lib/config');

const TABLES = [['accounts', 'id'], ['identities', 'provider,sub'], ['plans', 'key'], ['sessions', 'token_hash'], ['reset_tokens', 'token_hash'], ['setups', 'account_id'], ['services', 'id'], ['photos', 'id'],
  ['registrations', 'id'], ['payments', 'id'], ['listings', 'id'], ['favorites', 'account_id,ref'], ['follows', 'account_id,pro_id'], ['interests', 'account_id,listing_id'],
  ['appointments', 'id'], ['reviews', 'id'], ['conversations', 'id'], ['messages', 'id'], ['notifications', 'id'], ['groups', 'id'], ['group_members', 'group_id,account_id'],
  ['threads', 'id'], ['posts', 'id'], ['replies', 'id'], ['waitlist', 'id'], ['profile_events', 'id'], ['reports', 'id'], ['mod_cases', 'id'], ['mod_case_reports', 'case_id,report_id'], ['mod_events', 'id'], ['mod_sanctions', 'id'], ['mod_appeals', 'id'], ['mod_settings', 'key'], ['mod_usage', 'day'], ['job_marks', 'key']];
const qi = n => '"' + n + '"'; // "desc" e "end" são palavras reservadas no PostgreSQL
const log = (...a) => console.log(...a);
const die = m => { throw new Error(m); };

/* ---- adaptadores ---- */
function sqliteSrc(file, readOnly = true) {
  const db = new DatabaseSync(file, { readOnly });
  return {
    kind: 'sqlite', db,
    async cols(t) { return db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name); },
    async rows(t, cols, pk) { return db.prepare(`SELECT ${cols.map(qi).join(',')} FROM ${t} ORDER BY ${pk.split(',').map(qi).join(',')}`).all().map(r => cols.map(c => r[c])); },
    async count(t) { return db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n; },
    async close() { db.close(); }
  };
}
async function pgConn() {
  if (!cfg.databaseUrl) die('Defina DATABASE_URL (postgres://usuario:senha@host:5432/banco).');
  const pg = require('pg'); pg.types.setTypeParser(20, Number); pg.types.setTypeParser(1700, parseFloat);
  const ssl = cfg.pgSsl === 'require' ? { rejectUnauthorized: false } : cfg.pgSsl === 'disable' ? false : undefined;
  const c = new pg.Client({ connectionString: cfg.databaseUrl, ...(ssl !== undefined ? { ssl } : {}) }); await c.connect();
  return {
    kind: 'pg', c,
    async cols(t) { return (await c.query(`SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=$1 ORDER BY ordinal_position`, [t])).rows.map(r => r.column_name); },
    async rows(t, cols, pk) { return (await c.query(`SELECT ${cols.map(qi).join(',')} FROM ${t} ORDER BY ${pk.split(',').map(qi).join(',')}`)).rows.map(r => cols.map(k => r[k])); },
    async count(t) { return (await c.query(`SELECT COUNT(*) AS n FROM ${t}`)).rows[0].n; },
    async close() { await c.end(); }
  };
}
/* ---- checksum independente da ordem (soma dos hashes das linhas, 128 bits) ---- */
function digest(rows) {
  let sum = 0n; const M = (1n << 128n) - 1n;
  for (const r of rows) sum = (sum + BigInt('0x' + crypto.createHash('md5').update(JSON.stringify(r.map(v => typeof v === 'bigint' ? Number(v) : v))).digest('hex'))) & M;
  return sum.toString(16).padStart(32, '0');
}
async function sums(src, plan) { const out = {}; for (const p of plan) out[p.t] = { n: p.rows ? p.rows.length : await src.count(p.t), h: digest(p.rows || await src.rows(p.t, p.cols, p.pk)) }; return out; }

/* colunas comuns, com os avisos de sempre: coluna só na origem = perda de dados (aborta); só no destino = recebe o padrão */
async function planTables(src, dst) {
  const plan = [];
  for (const [t, pk] of TABLES) {
    const sc = await src.cols(t), dc = await dst.cols(t);
    if (!dc.length) die(`Tabela "${t}" não existe no destino. Aplique o esquema: node scripts/db-migrate.js up`);
    if (!sc.length && t === 'job_marks') { log('  aviso: a origem não tem job_marks (marcas de avisos já enviados); segue vazia no destino.'); plan.push({ t, pk, cols: dc, rows: [] }); continue; }
    if (!sc.length) die(`Tabela "${t}" não existe na origem.`);
    const extra = sc.filter(c => !dc.includes(c)); if (extra.length) die(`A origem tem coluna(s) que o destino não tem em "${t}": ${extra.join(', ')}. Abortado para não perder dados.`);
    const missing = dc.filter(c => !sc.includes(c)); if (missing.length) log(`  aviso: "${t}" não tem ${missing.join(', ')} na origem; o destino usa o valor padrão.`);
    const cols = dc.filter(c => sc.includes(c));
    plan.push({ t, pk, cols, rows: await src.rows(t, cols, pk) });
  }
  return plan;
}
function checkRows(plan) {
  for (const { t, rows, cols } of plan) for (const r of rows) r.forEach((v, i) => {
    if (typeof v === 'string' && v.includes('\u0000')) die(`Texto com caractere NUL em ${t}.${cols[i]}: o PostgreSQL não aceita. Corrija esse dado na origem.`);
  });
}
async function insertAll(dst, plan) {
  for (const { t, cols, rows } of plan) {
    const per = Math.max(1, Math.floor(30000 / cols.length));
    for (let i = 0; i < rows.length; i += per) {
      const chunk = rows.slice(i, i + per), params = [];
      const vals = chunk.map(r => '(' + r.map(v => { params.push(v); return '$' + params.length; }).join(',') + ')').join(',');
      await dst.c.query(`INSERT INTO ${t}(${cols.map(qi).join(',')}) VALUES ${vals}`, params);
    }
    log(`  ${t}: ${rows.length} linha(s)`);
  }
  for (const [t, pk] of TABLES) if (pk === 'id') await dst.c.query(`SELECT setval(pg_get_serial_sequence('${t}','id'), COALESCE((SELECT MAX(id) FROM ${t}),0)+1, false)`);
}
const same = (a, b) => TABLES.every(([t]) => a[t].n === b[t].n && a[t].h === b[t].h);
function report(a, b, la, lb) {
  let bad = 0;
  for (const [t] of TABLES) { const ok = a[t].n === b[t].n && a[t].h === b[t].h; if (!ok) bad++; log(`  ${ok ? 'OK ' : 'DIFERE'} ${t.padEnd(14)} ${la}: ${a[t].n} | ${lb}: ${b[t].n}${ok ? '' : '  (conteúdo ' + (a[t].h === b[t].h ? 'igual' : 'diferente') + ')'}`); }
  return bad;
}

/* ---- comandos ---- */
async function sqliteToPg(file, dry) {
  if (!file || !fs.existsSync(file)) die('Informe --sqlite com o arquivo do banco (ex.: --sqlite data/beautyhub.db).');
  const src = sqliteSrc(file), dst = await pgConn();
  try {
    const orphans = src.db.prepare('PRAGMA foreign_key_check').all();
    if (orphans.length) die('A origem tem registros órfãos (apontam para algo que não existe): ' + orphans.slice(0, 10).map(o => `${o.table}#${o.rowid}→${o.parent}`).join(', ') + (orphans.length > 10 ? ` e mais ${orphans.length - 10}` : '') + '. Corrija antes de migrar.');
    /* O Node lê texto do SQLite só até o primeiro NUL (\0), sem aviso; o PostgreSQL também não aceita NUL. Varredura em SQL, antes de copiar. */
    for (const [t] of TABLES) for (const c of await src.cols(t)) {
      const n = src.db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE instr(CAST(${qi(c)} AS BLOB), x'00') > 0`).get().n;
      if (n) die(`Há ${n} linha(s) com caractere NUL em ${t}.${c}. O texto seria cortado na cópia: corrija esse dado na origem antes de migrar.`);
    }
    log('Lendo a origem...'); const plan = await planTables(src, dst); checkRows(plan);
    for (const [t] of TABLES) { const n = await dst.count(t); if (n) die(`O destino não está vazio ("${t}" tem ${n} linha(s)). Use um banco novo.`); }
    log(dry ? 'Copiando (SIMULAÇÃO: tudo será desfeito no fim)...' : 'Copiando...');
    await dst.c.query('BEGIN');
    try {
      await insertAll(dst, plan);
      log('Conferindo contagem e checksum de cada tabela...');
      const a = await sums(src, plan), b = {}; for (const p of plan) b[p.t] = { n: await dst.count(p.t), h: digest(await dst.rows(p.t, p.cols, p.pk)) };
      if (report(a, b, 'origem', 'destino')) die('A conferência encontrou diferenças. Nada foi gravado (tudo desfeito).');
      if (dry) { await dst.c.query('ROLLBACK'); log('\nSIMULAÇÃO OK: a cópia e a conferência passaram e foram desfeitas. Nada foi gravado no PostgreSQL.'); }
      else { await dst.c.query('COMMIT'); log('\nMIGRAÇÃO CONCLUÍDA e conferida. A origem (SQLite) não foi alterada.'); }
    } catch (e) { try { await dst.c.query('ROLLBACK'); } catch { /* já desfeito */ } throw e; }
  } finally { await src.close(); await dst.close(); }
}
async function verify(file) {
  if (!file || !fs.existsSync(file)) die('Informe --sqlite com o arquivo do banco.');
  const src = sqliteSrc(file), dst = await pgConn();
  try {
    const plan = await planTables(src, dst), a = await sums(src, plan), b = {};
    for (const p of plan) b[p.t] = { n: await dst.count(p.t), h: digest(await dst.rows(p.t, p.cols, p.pk)) };
    const bad = report(a, b, 'sqlite', 'postgres'); if (bad) die(`${bad} tabela(s) diferem.`); log('\nBancos idênticos.');
  } finally { await src.close(); await dst.close(); }
}
async function pgToSqlite(out) {
  if (!out) die('Informe --out com o arquivo de saída (ex.: --out data/volta.db).');
  if (fs.existsSync(out)) die(`${out} já existe. Escolha outro nome: esta ferramenta nunca sobrescreve um banco.`);
  const tmp = out + '.tmp'; fs.rmSync(tmp, { force: true });
  process.env.DB_FILE = tmp; const drv = require('../lib/db-sqlite'); await drv.init(); // cria o esquema completo do SQLite
  const src = await pgConn(), dst = sqliteSrc(tmp, false);
  try {
    const plan = await planTables(src, dst); checkRows(plan);
    dst.db.exec('BEGIN');
    try {
      for (const { t, cols, rows } of plan) { const st = dst.db.prepare(`INSERT INTO ${t}(${cols.map(qi).join(',')}) VALUES(${cols.map(() => '?').join(',')})`); for (const r of rows) st.run(...r); log(`  ${t}: ${rows.length} linha(s)`); }
      log('Conferindo contagem e checksum de cada tabela...');
      const a = await sums(src, plan), b = {}; for (const p of plan) b[p.t] = { n: await dst.count(p.t), h: digest(await dst.rows(p.t, p.cols, p.pk)) };
      if (report(a, b, 'postgres', 'sqlite')) die('A conferência encontrou diferenças. O arquivo não foi criado.');
      dst.db.exec('COMMIT');
    } catch (e) { try { dst.db.exec('ROLLBACK'); } catch { /* já desfeito */ } throw e; }
    dst.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); await dst.close(); await drv.close();
    fs.renameSync(tmp, out); for (const x of ['-wal', '-shm']) fs.rmSync(tmp + x, { force: true });
    log(`\nCópia de volta concluída e conferida: ${out}`);
  } catch (e) { try { await dst.close(); } catch { /* */ } fs.rmSync(tmp, { force: true }); for (const x of ['-wal', '-shm']) fs.rmSync(tmp + x, { force: true }); throw e; }
  finally { await src.close(); }
}

const [cmd, ...rest] = process.argv.slice(2);
const opt = n => { const i = rest.indexOf('--' + n); return i >= 0 ? rest[i + 1] : undefined; };
(async () => {
  if (cmd === 'sqlite-to-pg') await sqliteToPg(opt('sqlite'), rest.includes('--dry-run'));
  else if (cmd === 'verify') await verify(opt('sqlite'));
  else if (cmd === 'pg-to-sqlite') await pgToSqlite(opt('out'));
  else die('Uso: db-copy.js sqlite-to-pg --sqlite ARQ [--dry-run] | verify --sqlite ARQ | pg-to-sqlite --out ARQ');
})().catch(e => { console.error('\nERRO:', e.message); process.exit(1); });
