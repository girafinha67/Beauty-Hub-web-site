'use strict';
const { R, HttpError } = require('../lib/http');
const V = require('../lib/validate');
const D = require('../lib/domain');
const N = require('../lib/notify');
const WL = require('../lib/waitlist');
const cfg = require('../lib/config');

const STEP = 30;
async function slotsFor(pro, dur, date, ignoreId = 0) {
  if (!pro.dias.includes(D.weekday(date))) return [];
  const open = D.toMin(pro.abre), close = D.toMin(pro.fecha);
  const busy = (await D.all(`SELECT time, duration FROM appointments WHERE pro_id=? AND date=? AND status IN ('solicitado','confirmado') AND id<>?`, pro.acc, date, +ignoreId || 0))
    .map(b => [D.toMin(b.time), D.toMin(b.time) + b.duration]);
  const nl = D.nowLocal(), out = [];
  for (let t = open; t + dur <= close; t += STEP) {
    if (date === nl.date && t <= nl.min) continue;
    if (busy.some(([s, e]) => t < e && s < t + dur)) continue;
    out.push(D.fromMin(t));
  }
  return out;
}
function checkDate(date) {
  if (!V.isDate(date)) throw new HttpError(400, 'Data inválida.');
  const nl = D.nowLocal();
  if (date < nl.date) throw new HttpError(400, 'Escolha uma data a partir de hoje.');
  const max = new Date(Date.parse(nl.date + 'T00:00:00Z') + 180 * 864e5).toISOString().slice(0, 10);
  if (date > max) throw new HttpError(400, 'Só é possível agendar com até 6 meses de antecedência.');
}
async function getPro(idStr, viewer) {
  const m = String(idStr).match(/^p(\d+)$/);
  const p = m && (await D.loadPros({ viewerId: viewer, id: +m[1] }))[0];
  if (!p) throw new HttpError(404, 'Profissional não encontrada.');
  return p;
}

R.get('/api/pros/:id/slots', { auth: true }, async ctx => {
  const pro = await getPro(ctx.params.id, ctx.account.id);
  checkDate(ctx.query.date);
  if (ctx.query.appt) { // v3: horários para remarcar (duração do próprio agendamento, ignorando o horário atual dele)
    const a = await D.one('SELECT * FROM appointments WHERE id=? AND client_id=? AND pro_id=?', +ctx.query.appt, ctx.account.id, pro.acc);
    if (!a) throw new HttpError(404, 'Agendamento não encontrado.');
    return { slots: await slotsFor(pro, a.duration, ctx.query.date, a.id) };
  }
  const svc = pro.services.find(s => s.id === +ctx.query.svc);
  if (!svc) throw new HttpError(400, 'Escolha um serviço.');
  return { slots: await slotsFor(pro, svc.d, ctx.query.date) };
});

R.post('/api/appointments', { auth: true }, async ctx => {
  const me = ctx.account, b = ctx.body;
  const pro = await getPro(b.pro, me.id);
  if (pro.acc === me.id) throw new HttpError(400, 'Você não pode agendar com o seu próprio perfil.');
  const svc = pro.services.find(s => s.id === +b.svc);
  if (!svc) throw new HttpError(400, 'Escolha um serviço.');
  checkDate(b.date);
  if (!V.isTime(b.time)) throw new HttpError(409, 'Esse horário não está mais disponível. Escolha outro.');
  /* Reserva atômica: a trava por profissional faz duas solicitações simultâneas para o mesmo horário esperarem uma pela outra;
     a segunda confere os horários de novo já enxergando a primeira e recebe 409 em vez de duplicar o agendamento. */
  return D.tx(async () => {
    await D.lock(pro.acc * 10 + 2);
    if (!(await slotsFor(pro, svc.d, b.date)).includes(b.time)) throw new HttpError(409, 'Esse horário não está mais disponível. Escolha outro.');
    const open = (await D.one(`SELECT COUNT(*) AS n FROM appointments WHERE client_id=? AND status='solicitado'`, me.id)).n;
    if (open >= 10) throw new HttpError(429, 'Você tem muitas solicitações em aberto. Aguarde as respostas.');
    const now = D.now();
    const r = await D.run('INSERT INTO appointments(client_id,pro_id,service,price,duration,date,time,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
      me.id, pro.acc, svc.n, svc.p, svc.d, b.date, b.time, 'solicitado', now, now);
    await D.notify(pro.acc, 'agenda', `${me.nome.split(' ')[0]} solicitou ${svc.n} em ${b.date.split('-').reverse().join('/')} às ${b.time}.`, 'agendamentos');
    await D.run(`UPDATE waitlist SET status='atendida' WHERE client_id=? AND pro_id=? AND status IN ('ativa','avisada')`, me.id, pro.acc);
    const when = `${N.dmy(b.date)} às ${b.time}`;
    N.fire(me.tel, `HAS BEAUTY: sua solicitação de ${svc.n} com ${pro.name} para ${when} foi enviada. Você recebe um aviso quando ela confirmar.`);
    N.fire(pro.wa, `HAS BEAUTY: ${me.nome.split(' ')[0]} solicitou ${svc.n} em ${when}. Confirme em Agendamentos.`);
    return { id: Number(r.lastInsertRowid) };
  });
});

function apptJson(a, me, plans) {
  const mine = a.client_id === me;
  const canReview = mine && a.status === 'concluido' && !a.review_id && a.pro_reviews;
  return {
    id: a.id, role: mine ? 'client' : 'pro', other: mine ? a.pro_name : a.client_name, otherId: mine ? a.pro_id : a.client_id,
    proRef: 'p' + a.pro_id, service: a.service, price: a.price, duration: a.duration, date: a.date, time: a.time, status: a.status,
    clientPhone: !mine && (a.status === 'confirmado' || a.status === 'concluido') ? a.client_tel : '',
    reviewed: !!a.review_id, canReview: !!canReview,
    reschedules: a.reschedules || 0, canReschedule: mine && ['solicitado', 'confirmado'].includes(a.status) && (a.reschedules || 0) < MAX_RESCHEDULES && a.date >= D.nowLocal().date
  };
}
R.get('/api/appointments', { auth: true }, async ctx => {
  const me = ctx.account.id, plans = await D.plansMap();
  const rows = await D.all(`SELECT a.*, COALESCE(NULLIF(s.nome_prof,''), p.nome) pro_name, c.nome client_name, c.tel client_tel, r.id review_id,
      reg.status rstatus, reg.plan, reg.pay_status, reg.paid_until
    FROM appointments a JOIN accounts p ON p.id=a.pro_id JOIN accounts c ON c.id=a.client_id
    LEFT JOIN setups s ON s.account_id=a.pro_id LEFT JOIN reviews r ON r.appointment_id=a.id
    LEFT JOIN registrations reg ON reg.account_id=a.pro_id
    WHERE a.client_id=? OR a.pro_id=? ORDER BY a.date, a.time`, me, me);
  rows.forEach(a => { a.pro_reviews = D.permsOf(a.plan ? { status: a.rstatus, pay_status: a.pay_status, paid_until: a.paid_until, plan: a.plan } : null, plans).avaliacoes; });
  return { items: rows.map(a => apptJson(a, me, plans)) };
});

module.exports = { slotsFor, checkDate, getPro };
const TEXT = { confirmado: 'confirmou', recusado: 'recusou', cancelado: 'cancelou', concluido: 'concluiu' };
R.patch('/api/appointments/:id', { auth: true }, async ctx => {
  const me = ctx.account, a = await D.one('SELECT * FROM appointments WHERE id=?', +ctx.params.id);
  if (!a || (a.client_id !== me.id && a.pro_id !== me.id)) throw new HttpError(404, 'Agendamento não encontrado.');
  const to = ctx.body.status, isPro = a.pro_id === me.id;
  const allowed = isPro
    ? { solicitado: ['confirmado', 'recusado'], confirmado: ['concluido', 'cancelado'] }
    : { solicitado: ['cancelado'], confirmado: ['cancelado'] };
  if (!(allowed[a.status] || []).includes(to)) throw new HttpError(409, 'Essa ação não está disponível para este agendamento.');
  if (to === 'concluido' && a.date > D.nowLocal().date) throw new HttpError(409, 'Só dá para concluir no dia do atendimento ou depois.');
  const upd = await D.run('UPDATE appointments SET status=?, updated_at=? WHERE id=? AND status=?', to, D.now(), a.id, a.status);
  if (!upd.changes) throw new HttpError(409, 'Esse agendamento acabou de ser alterado. Atualize a tela.');
  const who = (await D.one(`SELECT COALESCE(NULLIF(s.nome_prof,''), x.nome) n FROM accounts x LEFT JOIN setups s ON s.account_id=x.id WHERE x.id=?`, me.id)).n;
  await D.notify(isPro ? a.client_id : a.pro_id, 'agenda', `${who} ${TEXT[to]} o agendamento de ${a.service} (${a.date.split('-').reverse().join('/')} às ${a.time}).`, 'agendamentos');
  const other = await D.one('SELECT tel FROM accounts WHERE id=?', isPro ? a.client_id : a.pro_id);
  if (other) N.fire(other.tel, `HAS BEAUTY: ${who} ${TEXT[to]} o agendamento de ${a.service} em ${N.dmy(a.date)} às ${a.time}.`);
  if (to === 'cancelado' || to === 'recusado') WL.scanLater(a.pro_id); // abriu horário: avisa a fila de espera
  return { ok: true, status: to };
});

R.post('/api/appointments/:id/review', { auth: true }, async ctx => {
  const me = ctx.account, a = await D.one('SELECT * FROM appointments WHERE id=?', +ctx.params.id);
  if (!a || a.client_id !== me.id) throw new HttpError(404, 'Agendamento não encontrado.');
  if (a.status !== 'concluido') throw new HttpError(409, 'Você só pode avaliar depois que o atendimento for concluído.');
  if (await D.one('SELECT 1 FROM reviews WHERE appointment_id=?', a.id)) throw new HttpError(409, 'Você já avaliou este atendimento.');
  const pro = (await D.loadPros({ id: a.pro_id }))[0];
  if (!pro || !pro.canReview) throw new HttpError(409, 'Esta profissional não recebe avaliações no momento.');
  const nota = +ctx.body.nota, texto = V.str(ctx.body.texto, 600);
  if (!Number.isInteger(nota) || nota < 1 || nota > 5) throw new HttpError(422, 'Escolha uma nota de 1 a 5.', { nota: 'Escolha uma nota de 1 a 5.' });
  try { await D.run('INSERT INTO reviews(appointment_id,pro_id,author_id,nota,texto,status,created_at) VALUES(?,?,?,?,?,?,?)', a.id, a.pro_id, me.id, nota, texto, 'aprovada', D.now()); }
  catch (e) { if (D.isUnique(e)) throw new HttpError(409, 'Você já avaliou este atendimento.'); throw e; }
  await D.notify(a.pro_id, 'review', `${me.nome.split(' ')[0]} avaliou seu atendimento com ${nota} ${nota === 1 ? 'estrela' : 'estrelas'}.`, 'perfil');
  return { ok: true };
});

/* ---------- v3: remarcar ---------- */
const MAX_RESCHEDULES = 3;
R.post('/api/appointments/:id/reschedule', { auth: true }, async ctx => {
  const me = ctx.account, a = await D.one('SELECT * FROM appointments WHERE id=?', +ctx.params.id);
  if (!a || a.client_id !== me.id) throw new HttpError(404, 'Agendamento não encontrado.');
  if (!['solicitado', 'confirmado'].includes(a.status)) throw new HttpError(409, 'Este agendamento não pode mais ser remarcado.');
  const { date, time } = ctx.body;
  if (a.date < D.nowLocal().date) throw new HttpError(409, 'Este agendamento já passou. Faça uma nova solicitação.');
  if (a.reschedules >= MAX_RESCHEDULES) throw new HttpError(409, `Limite de ${MAX_RESCHEDULES} remarcações atingido. Cancele e faça uma nova solicitação.`);
  checkDate(date);
  if (!V.isTime(time)) throw new HttpError(409, 'Esse horário não está mais disponível. Escolha outro.');
  if (date === a.date && time === a.time) throw new HttpError(422, 'Escolha uma data ou horário diferente do atual.');
  const pro = await getPro('p' + a.pro_id, me.id);
  const when = `${N.dmy(date)} às ${time}`, before = `${N.dmy(a.date)} às ${a.time}`;
  await D.tx(async () => {
    await D.lock(pro.acc * 10 + 2);
    const cur = await D.one('SELECT * FROM appointments WHERE id=?', a.id);
    if (!cur || cur.status !== a.status || cur.reschedules >= MAX_RESCHEDULES) throw new HttpError(409, 'Esse agendamento acabou de ser alterado. Atualize a tela.');
    if (!(await slotsFor(pro, cur.duration, date, cur.id)).includes(time)) throw new HttpError(409, 'Esse horário não está mais disponível. Escolha outro.');
    const upd = await D.run(`UPDATE appointments SET date=?, time=?, status='solicitado', reschedules=reschedules+1, updated_at=? WHERE id=? AND status=?`, date, time, D.now(), a.id, a.status);
    if (!upd.changes) throw new HttpError(409, 'Esse agendamento acabou de ser alterado. Atualize a tela.');
    await D.notify(pro.acc, 'agenda', `${me.nome.split(' ')[0]} pediu para remarcar ${a.service} de ${before} para ${when}. Confirme em Agendamentos.`, 'agendamentos');
  });
  N.fire(pro.wa, `HAS BEAUTY: ${me.nome.split(' ')[0]} pediu para remarcar ${a.service} de ${before} para ${when}. Confirme em Agendamentos.`);
  WL.scanLater(a.pro_id); // o horário antigo ficou livre: avisa a fila de espera
  return { ok: true, status: 'solicitado' };
});

/* ---------- v3: adicionar ao calendário (.ics) ---------- */
const icsEsc = s => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsFold = line => { // linhas de no máximo 75 bytes; continuação começa com um espaço
  if (Buffer.byteLength(line) <= 75) return line;
  const out = []; let cur = '', n = 0;
  for (const ch of line) { const b = Buffer.byteLength(ch); if (n + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; n = 0; } cur += ch; n += b; }
  out.push(cur); return out.join('\r\n ');
};
/* Data e hora do relógio do negócio (APP_TZ) -> instante UTC. Duas passadas bastam (o deslocamento só muda na virada do horário de verão). */
function localToUtc(date, time) {
  const [y, mo, d] = date.split('-').map(Number), [h, mi] = time.split(':').map(Number);
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: cfg.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const want = Date.UTC(y, mo - 1, d, h, mi);
  let t = want;
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map(x => [x.type, x.value]));
    t += want - Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  }
  return new Date(t);
}
const icsDate = dt => dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
R.get('/api/appointments/:id/ics', { auth: true }, async ctx => {
  const me = ctx.account.id;
  const a = await D.one(`SELECT a.*, COALESCE(NULLIF(s.nome_prof,''), p.nome) pro_name, c.nome client_name,
      s.atend, s.mesmo, s.rua, s.num, s.bairro, s.cidade, s.uf, s.w
    FROM appointments a JOIN accounts p ON p.id=a.pro_id JOIN accounts c ON c.id=a.client_id LEFT JOIN setups s ON s.account_id=a.pro_id WHERE a.id=?`, +ctx.params.id);
  if (!a || (a.client_id !== me && a.pro_id !== me)) throw new HttpError(404, 'Agendamento não encontrado.');
  if (!['solicitado', 'confirmado', 'concluido'].includes(a.status)) throw new HttpError(409, 'Este agendamento foi cancelado ou recusado.');
  const mine = a.client_id === me, other = mine ? a.pro_name : a.client_name;
  const w = a.atend === 'domicilio' || a.mesmo ? a : { ...a, ...D.json(a.w, {}) };
  const loc = a.atend === 'domicilio' ? '' : [[w.rua, w.num].filter(Boolean).join(', '), w.bairro, [w.cidade, w.uf].filter(Boolean).join(' - ')].filter(Boolean).join(' - ');
  const start = localToUtc(a.date, a.time), end = new Date(start.getTime() + a.duration * 60000);
  const status = { solicitado: 'TENTATIVE', confirmado: 'CONFIRMED', concluido: 'CONFIRMED' }[a.status];
  const desc = [`${a.service} (${a.duration} min)`, mine ? `Profissional: ${a.pro_name}` : `Cliente: ${a.client_name}`,
    a.status === 'solicitado' ? 'Aguardando confirmação da profissional.' : '', `Valor: R$ ${Number(a.price).toFixed(2).replace('.', ',')}`].filter(Boolean).join('\n');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HAS BEAUTY//Agenda//PT-BR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-TIMEZONE:${cfg.tz}`,
    'BEGIN:VEVENT', `UID:agendamento-${a.id}@hasbeauty`, `DTSTAMP:${icsDate(new Date(a.updated_at || Date.now()))}`, `DTSTART:${icsDate(start)}`, `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsEsc(`${a.service} – ${other}`)}`, `DESCRIPTION:${icsEsc(desc)}`, ...(loc ? [`LOCATION:${icsEsc(loc)}`] : []), `STATUS:${status}`, 'TRANSP:OPAQUE',
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(`Amanhã: ${a.service} – ${other}`)}`, 'TRIGGER:-P1D', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'];
  return { __raw: { type: 'text/calendar; charset=utf-8', filename: `agendamento-${a.id}.ics`, body: lines.map(icsFold).join('\r\n') + '\r\n' } };
});
