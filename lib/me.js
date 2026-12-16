'use strict';
const cfg = require('./config');
const D = require('./domain');
const oauth = require('./oauth');
const { maskTel, maskDoc } = require('./validate');

const WK = { rua: '', num: '', bairro: '', cidade: '', uf: '', cep: '' };

async function regJson(accId, plans) {
  plans = plans || await D.plansMap();
  const r = await D.one('SELECT * FROM registrations WHERE account_id=?', accId);
  if (!r) return null;
  return {
    id: r.id, tipo: r.tipo, nome: r.nome, descricao: r.descricao, plan: r.plan, cycle: r.cycle,
    status: r.status, pay_status: r.pay_status, paid_until: r.paid_until, payOk: D.payOk(r), active: D.regActive(r),
    data: r.created_at.slice(0, 10), amount: plans[r.plan] ? D.planAmount(plans[r.plan], r.cycle) : 0
  };
}

async function setupJson(acc) {
  const [s, services, gallery] = await Promise.all([
    D.one('SELECT * FROM setups WHERE account_id=?', acc.id),
    D.all('SELECT id, nome AS n, preco AS p, duracao AS d FROM services WHERE account_id=? ORDER BY pos, id', acc.id),
    D.all('SELECT id, file AS url, service_id AS svc FROM photos WHERE account_id=? ORDER BY id', acc.id)
  ]);
  if (!s) {
    return { done: false, photo: '', banner: '', rua: '', num: '', bairro: '', cidade: '', uf: '', cep: '', lat: null, lng: null, pref: [], nomeProf: '', spec: '', anos: '', bio: '',
      doc: maskDoc(acc.doc), atend: 'estudio', mesmo: true, w: { ...WK }, raio: 10, services: [], dias: [2, 3, 4, 5, 6], abre: '09:00', fecha: '18:00', pagto: ['Pix'],
      wa: maskTel(acc.tel), ig: '', agenda: '', gallery };
  }
  return {
    done: !!s.done, photo: s.photo, banner: s.banner || '', rua: s.rua, num: s.num, bairro: s.bairro, cidade: s.cidade, uf: s.uf, cep: s.cep, lat: s.lat, lng: s.lng,
    pref: D.json(s.pref, []), nomeProf: s.nome_prof, spec: s.spec, anos: s.anos, bio: s.bio, doc: maskDoc(acc.doc),
    atend: s.atend, mesmo: !!s.mesmo, w: { ...WK, ...D.json(s.w, {}) }, raio: s.raio, services,
    dias: D.json(s.dias, []), abre: s.abre, fecha: s.fecha, pagto: D.json(s.pagto, []), wa: maskTel(s.wa), ig: s.ig, agenda: s.agenda, gallery
  };
}

async function counters(accId) {
  const [notif, msgs] = await Promise.all([
    D.one('SELECT COUNT(*) AS n FROM notifications WHERE account_id=? AND read=0', accId),
    D.one(`SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id=m.conv_id
      WHERE m.read_at IS NULL AND m.mod_hidden=0 AND m.sender_id<>? AND (c.a_id=? OR c.b_id=?)`, accId, accId, accId)
  ]);
  return { notif: notif.n, msgs: msgs.n };
}

async function meJson(acc) {
  const plans = await D.plansMap();
  const base = { cfg: { contactEmail: cfg.contactEmail, payments: !!cfg.mpToken, social: oauth.status() }, plans };
  if (!acc) return { account: null, ...base };
  /* Consultas independentes em paralelo: no PostgreSQL cada uma é uma ida e volta de rede. */
  const [ints, setup, reg, favs, follows, groups, counts, nFollowers] = await Promise.all([
    D.all(`SELECT i.listing_id AS id, l.mod FROM interests i JOIN listings l ON l.id=i.listing_id WHERE i.account_id=?`, acc.id),
    setupJson(acc), regJson(acc.id, plans),
    D.all('SELECT ref FROM favorites WHERE account_id=?', acc.id), D.all('SELECT pro_id FROM follows WHERE account_id=?', acc.id),
    D.all('SELECT group_id FROM group_members WHERE account_id=?', acc.id), counters(acc.id),
    D.one('SELECT COUNT(*) AS n FROM follows WHERE pro_id=?', acc.id)
  ]);
  return {
    ...base,
    account: { id: acc.id, nome: acc.nome, email: acc.email, tel: acc.tel, doc: acc.doc, obj: acc.obj, papel: acc.papel, role: acc.role, isPro: D.isProAcc(acc), needsProfile: !acc.doc, hasPassword: acc.pw !== '!', demo: /@demo\.hasbeauty\.invalid$/i.test(acc.email) },
    setup, reg,
    favs: favs.map(r => r.ref),
    follows: follows.map(r => 'p' + r.pro_id),
    interest: ints.filter(i => i.mod !== 'network').map(i => 'l' + i.id),
    joined: [
      ...ints.filter(i => i.mod === 'network').map(i => 'm:l' + i.id),
      ...groups.map(g => 'g:g' + g.group_id)
    ],
    counts: { ...counts, followers: Number(nFollowers.n), following: follows.length }
  };
}
module.exports = { meJson, setupJson, regJson, counters };
