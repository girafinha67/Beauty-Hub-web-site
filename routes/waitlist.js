'use strict';
const { R, HttpError } = require('../lib/http');
const V = require('../lib/validate');
const D = require('../lib/domain');

const addDays = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

R.post('/api/waitlist', { auth: true }, async ctx => {
  const me = ctx.account, b = ctx.body, m = String(b.pro || '').match(/^p(\d+)$/);
  const pro = m && (await D.loadPros({ viewerId: me.id, id: +m[1] }))[0];
  if (!pro) throw new HttpError(404, 'Profissional não encontrada.');
  if (pro.acc === me.id) throw new HttpError(400, 'Você não pode entrar na fila do seu próprio perfil.');
  const today = D.nowLocal().date;
  if (!V.isDate(b.from) || !V.isDate(b.to)) throw new HttpError(400, 'Escolha o período.');
  if (b.from < today || b.to < b.from) throw new HttpError(400, 'Escolha datas a partir de hoje, com o fim depois do início.');
  if (b.to > addDays(b.from, 30)) throw new HttpError(400, 'O período pode ter no máximo 30 dias.');
  const svcId = +b.svc || 0;
  if (svcId && !pro.services.some(s => s.id === svcId)) throw new HttpError(400, 'Serviço inválido.');
  const now = D.now();
  const old = await D.one(`SELECT id FROM waitlist WHERE client_id=? AND pro_id=? AND status IN ('ativa','avisada') ORDER BY id DESC`, me.id, pro.acc);
  if (old) { await D.run(`UPDATE waitlist SET service_id=?, date_from=?, date_to=?, status='ativa', notified_at='' WHERE id=?`, svcId, b.from, b.to, old.id); return { id: old.id }; }
  if ((await D.one(`SELECT COUNT(*) AS n FROM waitlist WHERE client_id=? AND status='ativa'`, me.id)).n >= 10) throw new HttpError(429, 'Você já está em 10 filas. Saia de alguma para entrar em outra.');
  const r = await D.run('INSERT INTO waitlist(client_id,pro_id,service_id,date_from,date_to,status,created_at) VALUES(?,?,?,?,?,?,?)', me.id, pro.acc, svcId, b.from, b.to, 'ativa', now);
  await D.notify(pro.acc, 'agenda', `${me.nome.split(' ')[0]} entrou na sua fila de espera (${b.from.split('-').reverse().join('/')} a ${b.to.split('-').reverse().join('/')}).`, 'agendamentos');
  return { id: Number(r.lastInsertRowid) };
});

R.get('/api/waitlist', { auth: true }, async ctx => {
  const me = ctx.account.id;
  const mine = await D.all(`SELECT w.id, w.service_id, w.date_from, w.date_to, w.status, w.pro_id, COALESCE(NULLIF(s.nome_prof,''), p.nome) AS pro_name,
      (SELECT nome FROM services WHERE id=w.service_id) AS svc
    FROM waitlist w JOIN accounts p ON p.id=w.pro_id LEFT JOIN setups s ON s.account_id=w.pro_id
    WHERE w.client_id=? AND w.status IN ('ativa','avisada') ORDER BY w.id DESC`, me);
  const forMe = await D.all(`SELECT w.id, w.date_from, w.date_to, w.status, c.nome AS cname, (SELECT nome FROM services WHERE id=w.service_id) AS svc
    FROM waitlist w JOIN accounts c ON c.id=w.client_id WHERE w.pro_id=? AND w.status IN ('ativa','avisada') ORDER BY w.id`, me);
  return {
    mine: mine.map(w => ({ id: w.id, proRef: 'p' + w.pro_id, pro: w.pro_name, service: w.svc || 'Qualquer serviço', from: w.date_from, to: w.date_to, status: w.status })),
    forMe: forMe.map(w => ({ id: w.id, client: String(w.cname).split(' ')[0], service: w.svc || 'Qualquer serviço', from: w.date_from, to: w.date_to, status: w.status }))
  };
});

R.delete('/api/waitlist/:id', { auth: true }, async ctx => {
  const r = await D.run(`UPDATE waitlist SET status='cancelada' WHERE id=? AND client_id=? AND status IN ('ativa','avisada')`, +ctx.params.id, ctx.account.id);
  if (!r.changes) throw new HttpError(404, 'Fila não encontrada.');
  return { ok: true };
});
