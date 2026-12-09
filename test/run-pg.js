'use strict';
/* Roda a suíte de testes contra um PostgreSQL de verdade. Cada arquivo de teste usa um banco novo (criado e apagado aqui).
   Uso: PG_ADMIN_URL=postgres://usuario:senha@host:5432/postgres node test/run-pg.js [arquivo.test.js ...]
   O usuário precisa poder criar bancos. NUNCA aponte para o banco de produção: os bancos de teste têm nome bh_test_*. */
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { Client } = require('pg');
const admin = process.env.PG_ADMIN_URL || 'postgres://bh:bh@127.0.0.1:54329/postgres';
const files = process.argv.length > 2 ? process.argv.slice(2) : fs.readdirSync(__dirname).filter(f => f.endsWith('.test.js')).map(f => path.join(__dirname, f));
const withDb = u => { const x = new URL(u); return name => { x.pathname = '/' + name; return x.toString(); }; };
(async () => {
  const mk = withDb(admin), c = new Client({ connectionString: admin }); await c.connect();
  let failed = 0;
  for (const f of files) {
    const name = 'bh_test_' + path.basename(f, '.test.js').replace(/\W/g, '_') + '_' + process.pid;
    await c.query(`DROP DATABASE IF EXISTS ${name}`); await c.query(`CREATE DATABASE ${name}`);
    console.log('\n=== ' + path.basename(f) + ' (PostgreSQL) ===');
    const r = spawnSync(process.execPath, ['--test', '--disable-warning=ExperimentalWarning', f], { stdio: 'inherit', env: { ...process.env, DATABASE_URL: mk(name), PG_SSL: 'disable' } });
    if (r.status) failed++;
    await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  }
  await c.end(); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e.message); process.exit(1); });
