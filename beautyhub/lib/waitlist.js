'use strict';
/* Fila de espera: a cliente escolhe uma profissional e um período; quando abre horário (cancelamento, recusa ou mais horas na agenda),
   avisamos quem entrou primeiro. O horário não fica reservado: quem pedir primeiro leva (mesma regra da Booksy). */
const D = require('./domain');
const N = require('./notify');

const MAX_NOTICES_PER_DAY = 3; // quantas pessoas da fila recebem aviso por horário aberto
const DAYS_AHEAD = 30;

const addDays = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

async function scan(proAcc) {
  const { slotsFor } = require('../routes/booking');
  const today = D.nowLocal().date;
  const rows = await D.all(`SELECT w.*, a.nome AS cname, a.tel AS ctel FROM waitlist w JOIN accounts a ON a.id=w.client_id
    WHERE w.status='ativa' ${proAcc ? 'AND w.pro_id=?' : ''} ORDER BY w.id`, ...(proAcc ? [proAcc] : []));
  const pros = new Map(), sent = new Map();
  for (const w of rows) {
    if (w.date_to < today) { await D.run(`UPDATE waitlist SET status='expirada' WHERE id=?`, w.id); continue; }
    if (!pros.has(w.pro_id)) pros.set(w.pro_id, (await D.loadPros({ id: w.pro_id }))[0] || null);
    const pro = pros.get(w.pro_id);
    if (!pro || !pro.services.length) continue;
    const svc = pro.services.find(s => s.id === w.service_id);
    const dur = svc ? svc.d : Math.min(...pro.services.map(s => s.d));
    const end = w.date_to < addDays(today, DAYS_AHEAD) ? w.date_to : addDays(today, DAYS_AHEAD);
    for (let d = w.date_from > today ? w.date_from : today; d <= end; d = addDays(d, 1)) {
      const slots = await slotsFor(pro, dur, d);
      if (!slots.length) continue;
      const key = w.pro_id + ':' + d;
      if ((sent.get(key) || 0) >= MAX_NOTICES_PER_DAY) break;
      sent.set(key, (sent.get(key) || 0) + 1);
      await D.run(`UPDATE waitlist SET status='avisada', notified_at=? WHERE id=?`, D.now(), w.id);
      const when = `${N.dmy(d)} às ${slots[0]}`;
      await D.notify(w.client_id, 'agenda', `Abriu um horário com ${pro.name}: ${when}. Quem pedir primeiro leva.`, 'profissional/' + pro.id);
      N.fire(w.ctel, `HAS BEAUTY: abriu um horário com ${pro.name} em ${when}. Abra o app e solicite agora, quem pedir primeiro leva.`);
      break;
    }
  }
}
/* dispara depois da resposta, sem derrubar a requisição */
const scanLater = proAcc => { scan(proAcc).catch(e => console.error('[fila]', e.message)); };
module.exports = { scan, scanLater };
