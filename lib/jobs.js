'use strict';
const fs = require('node:fs');
const path = require('node:path');
const cfg = require('./config');
const { one, all, run, now, exclusive, driver } = require('./db');

const marked = async k => !!(await one('SELECT 1 FROM job_marks WHERE key=?', k));
/* true só para quem marcou primeiro: com várias instâncias, apenas uma envia cada aviso. */
const mark = async k => (await run('INSERT INTO job_marks(key,at) VALUES(?,?) ON CONFLICT DO NOTHING', k, now())).changes > 0;
const dmy = d => d.slice(0, 10).split('-').reverse().join('/');

async function notify(accountId, kind, text, link) {
  await run('INSERT INTO notifications(account_id,kind,text,link,read,created_at) VALUES(?,?,?,?,0,?)', accountId, kind, text, link || '', now());
}

/* Avisa 3 dias antes de o plano vencer e quando vence. */
async function planNotices() {
  const soon = new Date(Date.now() + 3 * 864e5).toISOString();
  for (const r of await all(`SELECT id, account_id, paid_until FROM registrations WHERE pay_status='pago' AND paid_until IS NOT NULL AND paid_until>? AND paid_until<=?`, now(), soon)) {
    if (!(await mark(`plan-soon:${r.id}:${r.paid_until}`))) continue;
    await notify(r.account_id, 'plano', `Seu plano vence em ${dmy(r.paid_until)}. Renove para manter os recursos ativos.`, 'meu-perfil');
  }
  for (const r of await all(`SELECT id, account_id, paid_until FROM registrations WHERE pay_status='pago' AND paid_until IS NOT NULL AND paid_until<=?`, now())) {
    if (!(await mark(`plan-end:${r.id}:${r.paid_until}`))) continue;
    await notify(r.account_id, 'plano', `Seu plano venceu em ${dmy(r.paid_until)}. Faça o pagamento para reativar.`, 'meu-perfil');
  }
}

/* Lembrete no dia anterior para cliente e profissional. */
async function appointmentReminders() {
  const d = new Date(Date.now() + 864e5);
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: cfg.tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const tomorrow = fmt.format(d);
  for (const a of await all(`SELECT id, client_id, pro_id, service, time FROM appointments WHERE status='confirmado' AND date=?`, tomorrow)) {
    if (!(await mark(`appt-rem:${a.id}`))) continue;
    await notify(a.client_id, 'agenda', `Lembrete: ${a.service} amanhã às ${a.time}.`, 'agenda');
    await notify(a.pro_id, 'agenda', `Lembrete: atendimento de ${a.service} amanhã às ${a.time}.`, 'agenda');
  }
}

/* Cópia consistente do banco SQLite (1 por dia, guarda as 7 últimas). No PostgreSQL os backups ficam por conta do serviço gerenciado. */
async function backup() {
  if (driver !== 'sqlite' || process.env.DB_FILE === ':memory:') return null;
  const dir = path.join(cfg.dataDir, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `beautyhub-${new Date().toISOString().slice(0, 10)}.db`);
  if (fs.existsSync(file)) return null;
  await exclusive(db => db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`)); // sem transação aberta na conexão
  fs.readdirSync(dir).filter(f => /^beautyhub-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -7)
    .forEach(f => fs.unlinkSync(path.join(dir, f)));
  return file;
}

async function cleanup() {
  await run('DELETE FROM job_marks WHERE at<?', new Date(Date.now() - 90 * 864e5).toISOString());
  if (driver === 'sqlite') await exclusive(db => db.exec('PRAGMA wal_checkpoint(TRUNCATE)'));
}

async function runAll() {
  for (const fn of [planNotices, appointmentReminders, backup, cleanup]) {
    try { await fn(); } catch (e) { console.error('[rotina]', fn.name, e.message); }
  }
}
function startJobs() {
  setTimeout(runAll, 5000).unref();
  return setInterval(runAll, 36e5).unref();
}
module.exports = { startJobs, runAll, planNotices, appointmentReminders, backup };
