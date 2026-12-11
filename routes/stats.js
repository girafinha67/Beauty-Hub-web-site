'use strict';
/* Estatísticas do perfil: visualizações e cliques. A profissional vê só os números do próprio perfil. */
const crypto = require('node:crypto');
const { R, HttpError } = require('../lib/http');
const D = require('../lib/domain');
const { limiter } = require('../lib/security');

const KINDS = ['view', 'whatsapp', 'instagram', 'agenda', 'book', 'message'];
const track = limiter(120, 6e4, 'profile-track');

R.post('/api/pros/:id/track', async ctx => {
  const m = String(ctx.params.id).match(/^p(\d+)$/), kind = String(ctx.body.kind || '');
  if (!m || !KINDS.includes(kind)) throw new HttpError(400, 'Evento inválido.');
  const id = +m[1], me = ctx.account ? ctx.account.id : 0;
  if (me === id) return { ok: true }; // a própria profissional não conta
  const viewer = me ? 'a' + me : 'v' + crypto.createHash('sha256').update(ctx.ip + '|' + (ctx.req.headers['user-agent'] || '')).digest('hex').slice(0, 16);
  if (!(await track(viewer))) return { ok: true };
  if (!(await D.one('SELECT 1 AS x FROM setups WHERE account_id=? AND done=1', id))) return { ok: true };
  const day = D.nowLocal().date;
  if (kind === 'view' && await D.one(`SELECT 1 AS x FROM profile_events WHERE pro_id=? AND kind='view' AND viewer=? AND day=?`, id, viewer, day)) return { ok: true }; // 1 visualização por pessoa por dia
  await D.run('INSERT INTO profile_events(pro_id,kind,viewer,day,created_at) VALUES(?,?,?,?,?)', id, kind, viewer, day, D.now());
  return { ok: true };
});

R.get('/api/me/stats', { auth: true }, async ctx => {
  const id = ctx.account.id, days = [7, 30, 90].includes(+ctx.query.days) ? +ctx.query.days : 30;
  const today = D.nowLocal().date;
  const from = new Date(Date.parse(today + 'T00:00:00Z') - (days - 1) * 864e5).toISOString().slice(0, 10);
  const rows = await D.all(`SELECT kind, day, COUNT(*) AS n, COUNT(DISTINCT viewer) AS u FROM profile_events WHERE pro_id=? AND day>=? GROUP BY kind, day`, id, from);
  const people = Number((await D.one(`SELECT COUNT(DISTINCT viewer) AS n FROM profile_events WHERE pro_id=? AND day>=?`, id, from)).n);
  const totals = Object.fromEntries(KINDS.map(k => [k, 0]));
  const byDay = {};
  rows.forEach(r => { totals[r.kind] += Number(r.n); if (r.kind === 'view') byDay[r.day] = Number(r.n); });
  const series = [];
  for (let i = 0; i < days; i++) { const d = new Date(Date.parse(from + 'T00:00:00Z') + i * 864e5).toISOString().slice(0, 10); series.push({ day: d, views: byDay[d] || 0 }); }
  return { days, people, totals, clicks: totals.whatsapp + totals.instagram + totals.agenda + totals.book + totals.message, series };
});

/* Ranking explicado: mostra à profissional o que realmente pesa na ordem da busca e o que faz o perfil aparecer nos filtros.
   Ordem real (routes/pros.js): 1) mesma cidade da cliente, 2) destaque do plano, 3) nota média. Mesma regra aqui para a posição na cidade. */
R.get('/api/me/ranking', { auth: true }, async ctx => {
  const acc = ctx.account;
  if (!D.isProAcc(acc)) throw new HttpError(403, 'Disponível para perfis profissionais.');
  const me = (await D.loadPros({ viewerId: acc.id, id: acc.id }))[0];
  if (!me) return { ready: false, items: [], factors: [] };
  const reg = await D.one('SELECT * FROM registrations WHERE account_id=?', acc.id);
  const perms = D.permsOf(reg, await D.plansMap());
  const city = D.norm(me.city), peers = (await D.loadPros({ viewerId: 0 })).filter(p => D.norm(p.city) === city);
  const better = peers.filter(p => p.acc !== me.acc && (p.boost > me.boost || (p.boost === me.boost && p.rating > me.rating))).length;
  const total = Math.max(peers.length, 1);
  const hasPhoto = !!(me.cover || me.photo), hasHours = !!(me.dias.length && me.abre && me.fecha);
  const item = (key, label, done, why, go) => ({ key, label, done: !!done, why, go });
  return {
    ready: true, city: me.city, position: better + 1, total,
    rating: me.rating, reviews: me.reviews, boost: me.boost,
    factors: [
      { key: 'cidade', title: 'Cidade', text: `Quem busca vê primeiro as profissionais da própria cidade. Seu perfil aparece em ${me.city}.` },
      { key: 'plano', title: 'Destaque do plano', text: me.boost ? (me.boost > 1 ? 'Seu plano tem prioridade na busca e destaque na home.' : 'Seu plano dá prioridade na busca.') : 'Seu plano atual não tem prioridade na busca. Planos com destaque aparecem antes entre perfis da mesma cidade.' },
      { key: 'nota', title: 'Nota e avaliações', text: me.reviews ? `Sua nota média é ${String(me.rating).replace('.', ',')} em ${me.reviews} avaliação(ões). Entre perfis com o mesmo destaque, a nota maior vem primeiro.` : 'Você ainda não tem avaliações. Peça às suas clientes: depois de concluir o atendimento, elas recebem o convite automaticamente.' }
    ],
    items: [
      item('fotos', 'Foto de perfil ou trabalho', hasPhoto, 'Quem filtra por "com fotos" só vê perfis que têm foto.', 'configurar-perfil'),
      item('servicos', 'Serviços com preço e duração', me.services.length > 0, 'Sem serviço cadastrado ninguém consegue solicitar horário.', 'meu-perfil'),
      item('horarios', 'Dias e horário de atendimento', hasHours, 'Os filtros "atende hoje" e dias da semana usam esses dados.', 'configurar-perfil'),
      item('wa', 'WhatsApp para contato', !!me.wa, 'O filtro "com WhatsApp" esconde perfis sem número.', 'configurar-perfil'),
      item('agenda', 'Agenda online', !!me.agenda || perms.agendamento, 'Perfis com agenda aparecem no filtro "agenda online".', 'meu-perfil'),
      item('avaliacoes', 'Pelo menos 1 avaliação', me.reviews > 0, 'O filtro "com avaliações" e a nota só valem para quem já foi avaliada.', 'agendamentos'),
      item('selo', 'Selo de verificação', me.verified, 'O selo dourado Lash Quality aumenta a confiança de quem está comparando perfis.', 'meu-perfil')
    ]
  };
});
