'use strict';
// Uso: node scripts/make-admin.js email@dominio.com   (a conta precisa já existir)
// Usa o mesmo banco do servidor (SQLite em DATA_DIR ou PostgreSQL se DATABASE_URL estiver definida).
const db = require('../lib/db');
(async () => {
  const email = String(process.argv[2] || '').trim().toLowerCase();
  if (!email) { console.error('Informe o e-mail: node scripts/make-admin.js email@dominio.com'); process.exit(1); }
  await db.init();
  const a = await db.one('SELECT id FROM accounts WHERE lower(email)=?', email);
  if (!a) { console.error('Nenhuma conta com esse e-mail. Crie a conta no site primeiro.'); await db.close(); process.exit(1); }
  await db.run(`UPDATE accounts SET role='admin' WHERE id=?`, a.id);
  console.log('Pronto: ' + email + ' agora é administradora.');
  await db.close();
})().catch(e => { console.error(e.message); process.exit(1); });
