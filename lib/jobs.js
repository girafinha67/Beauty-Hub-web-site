'use strict';
const fs = require('node:fs');
const path = require('node:path');
const cfg = require('./config');
const { one, all, run, now, exclusive, driver } = require('./db');
const { nowLocal, toMin, plansMap, permsOf } = require('./domain');
const { fire } = require('./notify');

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

/* Minutos entre agora e o início do atendimento, no fuso do negócio. */
function minutesAway(a, nl) { return ((Date.parse(a.date) - Date.parse(nl.date)) / 864e5) * 1440 + toMin(a.time) - nl.min; }

/* Lembretes por atendimento confirmado: ~24h antes e ~2h antes (WhatsApp/SMS curtos para a cliente, aviso no app para as duas).
   Se o horário foi confirmado há menos de 3h, o lembrete de 24h não sai (ela acabou de receber a confirmação). */
async function appointmentReminders() {
  const nl = nowLocal(), tomorrow = new Date(Date.parse(nl.date + 'T00:00:00Z') + 2 * 864e5).toISOString().slice(0, 10);
  const rows = await all(`SELECT a.id, a.client_id, a.pro_id, a.service, a.date, a.time, a.updated_at, c.tel AS ctel,
      COALESCE(NULLIF(s.nome_prof,''), p.nome) AS pro_name
    FROM appointments a JOIN accounts c ON c.id=a.client_id JOIN accounts p ON p.id=a.pro_id LEFT JOIN setups s ON s.account_id=a.pro_id
    WHERE a.status='confirmado' AND a.date>=? AND a.date<=?`, nl.date, tomorrow);
  const recent = new Date(Date.now() - 3 * 36e5).toISOString();
  for (const a of rows) {
    const away = minutesAway(a, nl);
    if (away > 180 && away <= 1440 && a.updated_at < recent && await mark(`appt-rem24:${a.id}`)) {
      const day = a.date === nl.date ? 'hoje' : 'amanhã';
      await notify(a.client_id, 'agenda', `Lembrete: ${a.service} com ${a.pro_name} ${day} às ${a.time}. Precisa remarcar? Cancele em Agendamentos.`, 'agendamentos');
      await notify(a.pro_id, 'agenda', `Lembrete: atendimento de ${a.service} ${day} às ${a.time}.`, 'agendamentos');
      fire(a.ctel, `HAS BEAUTY: lembrete do seu ${a.service} com ${a.pro_name} ${day} às ${a.time}. Se não puder ir, cancele no app para liberar o horário.`);
    }
    if (away > 0 && away <= 120 && await mark(`appt-rem2:${a.id}`)) {
      await notify(a.client_id, 'agenda', `Daqui a pouco: ${a.service} com ${a.pro_name} às ${a.time}.`, 'agendamentos');
      fire(a.ctel, `HAS BEAUTY: seu ${a.service} com ${a.pro_name} é hoje às ${a.time}. Até já!`);
    }
  }
}

/* Pedido de avaliação: 2h depois de "concluído" (primeiro pedido, com aviso no app e WhatsApp/SMS) e um lembrete no dia seguinte (só no app).
   Para por aí: no máximo 2 pedidos por atendimento, durante 7 dias. Só para profissionais cujo plano tem avaliações. */
async function reviewRequests() {
  const plans = await plansMap();
  const since = new Date(Date.now() - 7 * 864e5).toISOString(), t2 = new Date(Date.now() - 2 * 36e5).toISOString(), t26 = new Date(Date.now() - 26 * 36e5).toISOString();
  const rows = await all(`SELECT a.id, a.client_id, a.service, a.updated_at, c.tel AS ctel, COALESCE(NULLIF(s.nome_prof,''), p.nome) AS pro_name,
      reg.status rstatus, reg.plan, reg.pay_status, reg.paid_until
    FROM appointments a JOIN accounts c ON c.id=a.client_id JOIN accounts p ON p.id=a.pro_id LEFT JOIN setups s ON s.account_id=a.pro_id
    LEFT JOIN registrations reg ON reg.account_id=a.pro_id LEFT JOIN reviews r ON r.appointment_id=a.id
    WHERE a.status='concluido' AND r.id IS NULL AND a.updated_at>=? AND a.updated_at<=?`, since, t2);
  for (const a of rows) {
    if (!permsOf(a.plan ? { status: a.rstatus, pay_status: a.pay_status, paid_until: a.paid_until, plan: a.plan } : null, plans).avaliacoes) continue;
    if (await mark(`rev-ask1:${a.id}`)) {
      await notify(a.client_id, 'avaliacao', `Como foi seu ${a.service} com ${a.pro_name}? Avaliar leva menos de 1 minuto e ajuda outras clientes.`, 'agendamentos');
      fire(a.ctel, `HAS BEAUTY: como foi seu ${a.service} com ${a.pro_name}? Conte em 1 minuto: abra Agendamentos e toque em Avaliar.`);
    } else if (a.updated_at <= t26 && await mark(`rev-ask2:${a.id}`)) {
      await notify(a.client_id, 'avaliacao', `Sua opinião sobre ${a.pro_name} ainda faz diferença. Avalie seu ${a.service} em Agendamentos.`, 'agendamentos');
    }
  }
}

/* Fila de espera: procura horário livre para quem está na fila (cancelamentos, agenda ampliada) e encerra pedidos vencidos. */
async function waitlistScan() { await require('./waitlist').scan(); }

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

/* Fila da moderação (o que ficou para depois: franquia do dia, falha temporária, instância reiniciada). */
async function moderationQueue() { await require('./moderation').processQueue(10); }

/* Roda a cada 10 minutos (lembretes e avisos precisam de hora marcada); backup, limpeza e avisos de plano só 1 vez por hora. */
let tick = 0;
async function runAll() {
  const hourly = tick++ % 6 === 0;
  for (const fn of hourly ? [planNotices, appointmentReminders, reviewRequests, waitlistScan, moderationQueue, backup, cleanup] : [appointmentReminders, reviewRequests, waitlistScan, moderationQueue]) {
    try { await fn(); } catch (e) { console.error('[rotina]', fn.name, e.message); }
  }
}
function startJobs() {
  setTimeout(runAll, 5000).unref();
  setInterval(() => moderationQueue().catch(e => console.error('[rotina] moderação', e.message)), 6e4).unref();
  return setInterval(runAll, 6e5).unref();
}
module.exports = { startJobs, runAll, planNotices, appointmentReminders, reviewRequests, waitlistScan, backup };
