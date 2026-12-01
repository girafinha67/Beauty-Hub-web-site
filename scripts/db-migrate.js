'use strict';
/* Migrações do esquema do PostgreSQL.
     node scripts/db-migrate.js status
     node scripts/db-migrate.js up
     node scripts/db-migrate.js down --yes     (DESTRUTIVO: apaga as tabelas da última migração; faça backup antes)
   Usa DATABASE_URL (e PG_SSL se precisar). */
const cfg = require('../lib/config');
const migrate = require('../lib/migrate');
const [cmd = 'status', ...flags] = process.argv.slice(2);
(async () => {
  if (!cfg.databaseUrl) throw new Error('Defina DATABASE_URL (postgres://usuario:senha@host:5432/banco).');
  const pg = require('pg'); pg.types.setTypeParser(20, Number);
  const ssl = cfg.pgSsl === 'require' ? { rejectUnauthorized: false } : cfg.pgSsl === 'disable' ? false : undefined;
  const pool = new pg.Pool({ connectionString: cfg.databaseUrl, max: 2, ...(ssl !== undefined ? { ssl } : {}) });
  try {
    if (cmd === 'status') console.log(JSON.stringify(await migrate.status(pool), null, 2));
    else if (cmd === 'up') { const r = await migrate.up(pool, console.log); console.log(r.length ? 'Aplicadas: ' + r.join(', ') : 'Nada a aplicar: o banco já está atualizado.'); }
    else if (cmd === 'down') {
      if (!flags.includes('--yes')) throw new Error('Isto APAGA tabelas e dados. Confirme com: node scripts/db-migrate.js down --yes');
      console.log('Revertidas:', (await migrate.down(pool, 1, console.log)).join(', ') || 'nenhuma');
    } else throw new Error('Comando desconhecido: ' + cmd + ' (use status, up ou down)');
  } finally { await pool.end(); }
})().catch(e => { console.error('ERRO:', e.message); process.exit(1); });
