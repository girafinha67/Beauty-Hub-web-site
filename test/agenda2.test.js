'use strict';
/* v2.12: avaliação automática, lembretes, fila de espera, portfólio ligado ao serviço e ranking explicado. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, CPF } = require('./helpers');
let T, pro, cli, cli2, adm, ref, svcId, accId;
const signup = (c, o) => c.post('/api/auth/signup', { nome: 'Maria Silva', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'encontrar', papel: 'Cliente', ...o });
/* dia no fuso do negócio (não UTC): à noite no Brasil o UTC já virou o dia seguinte */
const day = n => new Date(new Date(require('../lib/domain').nowLocal().date + 'T12:00:00Z').getTime() + n * 864e5).toISOString().slice(0, 10);

before(async () => {
  T = await boot(); pro = T.client(); cli = T.client(); cli2 = T.client(); adm = T.client();
  assert.equal((await signup(pro, { nome: 'Helena Duarte', doc: CPF[0], email: 'h@x.com', obj: 'divulgar', papel: '' })).status, 200);
  assert.equal((await signup(cli, { nome: 'Ana Cliente', doc: CPF[1], email: 'a@x.com' })).status, 200);
  assert.equal((await signup(cli2, { nome: 'Bia Cliente', doc: CPF[3], email: 'b@x.com' })).status, 200);
  assert.equal((await signup(adm, { nome: 'Admin Geral', doc: CPF[2], email: 'adm@x.com' })).status, 200);
  await T.db.run(`UPDATE accounts SET role='admin' WHERE email='adm@x.com'`);
  const addr = { cep: '80010-000', rua: 'Rua A', num: '10', bairro: 'Centro', cidade: 'Curitiba', uf: 'PR' };
  assert.equal((await pro.put('/api/me/setup', { ...addr, nomeProf: 'Helena Lash', spec: 'Lash Designer', doc: CPF[0], bio: 'Volume', atend: 'estudio', mesmo: true,
    services: [{ n: 'Volume russo', p: 260, d: 120 }, { n: 'Manutenção', p: 130, d: 60 }], dias: [0, 1, 2, 3, 4, 5, 6], abre: '08:00', fecha: '20:00', pagto: ['Pix'], wa: '(41) 99999-0000', ig: '' })).status, 200);
  accId = (await pro.get('/api/me')).body.account.id; ref = 'p' + accId;
  svcId = (await cli.get('/api/pros')).body.items[0].services[0].id;
  const r = await pro.post('/api/registration', { tipo: 'profissional', nome: 'Helena Lash', descricao: '', plan: 'profissional', cycle: 'mensal' });
  await adm.patch('/api/admin/registrations/' + r.body.reg.id, { status: 'aprovado' });
  await adm.patch('/api/admin/registrations/' + r.body.reg.id, { pay_status: 'pago', verified: true });
});
after(() => T.server.close());

test('avaliação automática: 2h depois de concluir a cliente recebe 1 pedido e, no dia seguinte, 1 lembrete; depois nada mais', async () => {
  const jobs = require('../lib/jobs');
  const id = (await cli.post('/api/appointments', { pro: ref, svc: svcId, date: day(2), time: '09:00' })).body.id;
  await pro.patch('/api/appointments/' + id, { status: 'confirmado' });
  await T.db.run('UPDATE appointments SET date=? WHERE id=?', day(-1), id); // atendimento de ontem
  assert.equal((await pro.patch('/api/appointments/' + id, { status: 'concluido' })).status, 200);
  await jobs.reviewRequests();
  const count = async () => (await T.db.one(`SELECT COUNT(*) n FROM notifications WHERE kind='avaliacao'`)).n;
  assert.equal(await count(), 0, 'ainda não passaram 2h');
  await T.db.run('UPDATE appointments SET updated_at=? WHERE id=?', new Date(Date.now() - 3 * 36e5).toISOString(), id);
  await jobs.reviewRequests(); await jobs.reviewRequests();
  assert.equal(await count(), 1, 'um pedido, sem repetir');
  await T.db.run('UPDATE appointments SET updated_at=? WHERE id=?', new Date(Date.now() - 30 * 36e5).toISOString(), id);
  await jobs.reviewRequests(); await jobs.reviewRequests();
  assert.equal(await count(), 2, 'um lembrete');
  assert.equal((await cli.post(`/api/appointments/${id}/review`, { nota: 5, texto: 'Ótima' })).status, 200);
  await T.db.run('DELETE FROM job_marks'); await jobs.reviewRequests();
  assert.equal(await count(), 2, 'avaliado: não pede mais');
});

test('lembretes: 24h antes (uma vez) e 2h antes (uma vez), só de horários confirmados', async () => {
  const jobs = require('../lib/jobs'), D = require('../lib/domain');
  const nl = D.nowLocal(), start = nl.min + 600; // daqui a 10h, no fuso do negócio
  const date = start >= 1440 ? day(1) : nl.date, time = D.fromMin(start % 1440);
  await T.db.run(`INSERT INTO appointments(client_id,pro_id,service,price,duration,date,time,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
    (await T.db.one(`SELECT id FROM accounts WHERE email='a@x.com'`)).id, accId, 'Manutenção', 130, 60, date, time, 'confirmado', '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z');
  await jobs.appointmentReminders(); await jobs.appointmentReminders();
  assert.equal((await T.db.one(`SELECT COUNT(*) n FROM job_marks WHERE key LIKE 'appt-rem24:%'`)).n, 1);
  assert.equal((await T.db.one(`SELECT COUNT(*) n FROM job_marks WHERE key LIKE 'appt-rem2:%'`)).n, 0, 'ainda falta mais de 2h');
  assert.equal((await T.db.one(`SELECT COUNT(*) n FROM notifications WHERE kind='agenda' AND text LIKE 'Lembrete:%'`)).n >= 2, true, 'cliente e profissional avisadas');
});

test('fila de espera: entra, é avisada quando há horário livre (uma vez) e sai do pedido ao agendar', async () => {
  const jobs = require('../lib/jobs');
  assert.equal((await cli2.post('/api/waitlist', { pro: ref, svc: svcId, from: day(-1), to: day(5) })).status, 400, 'datas passadas');
  assert.equal((await cli2.post('/api/waitlist', { pro: ref, svc: svcId, from: day(1), to: day(60) })).status, 400, 'período > 30 dias');
  assert.equal((await pro.post('/api/waitlist', { pro: ref, svc: svcId, from: day(1), to: day(5) })).status, 400, 'não na própria fila');
  const r = await cli2.post('/api/waitlist', { pro: ref, svc: svcId, from: day(5), to: day(8) });
  assert.equal(r.status, 200);
  let l = (await cli2.get('/api/waitlist')).body;
  assert.equal(l.mine.length, 1); assert.equal(l.mine[0].pro, 'Helena Lash');
  assert.equal((await pro.get('/api/waitlist')).body.forMe[0].client, 'Bia');
  await jobs.waitlistScan(); // a agenda tem horário livre no período: avisa
  l = (await cli2.get('/api/waitlist')).body; assert.equal(l.mine[0].status, 'avisada');
  assert.equal((await T.db.one(`SELECT COUNT(*) n FROM notifications WHERE text LIKE 'Abriu um horário%'`)).n, 1);
  await jobs.waitlistScan();
  assert.equal((await T.db.one(`SELECT COUNT(*) n FROM notifications WHERE text LIKE 'Abriu um horário%'`)).n, 1, 'sem repetir');
  assert.equal((await cli2.post('/api/appointments', { pro: ref, svc: svcId, date: day(5), time: '10:00' })).status, 200);
  assert.equal((await cli2.get('/api/waitlist')).body.mine.length, 0, 'agendou: sai da fila');
  const r2 = await cli.post('/api/waitlist', { pro: ref, svc: 0, from: day(2), to: day(3) });
  assert.equal((await cli.del('/api/waitlist/' + r2.body.id)).status, 200);
  assert.equal((await cli2.del('/api/waitlist/' + r2.body.id)).status, 404, 'só a dona sai da própria fila');
});

test('portfólio ligado ao serviço: marca a foto, a cliente vê o serviço e só serviços ativos aparecem', async () => {
  const { PNG_CLEAN } = require('./fixtures');
  const up = await pro.raw('/api/me/gallery', PNG_CLEAN); assert.equal(up.status, 200);
  const pid = up.body.id;
  assert.equal((await pro.put('/api/me/gallery/' + pid, { service: 999999 })).status, 400);
  assert.equal((await cli.put('/api/me/gallery/' + pid, { service: svcId })).status, 404, 'foto de outra pessoa');
  assert.equal((await pro.put('/api/me/gallery/' + pid, { service: svcId })).status, 200);
  let p = (await cli.get('/api/pros/' + ref)).body;
  assert.equal(p.portfolio.length, 1); assert.equal(p.portfolio[0].svc, svcId);
  assert.equal((await pro.get('/api/me/setup')).body.gallery[0].svc, svcId);
  assert.equal((await pro.put('/api/me/gallery/' + pid, { service: 0 })).status, 200);
});

test('ranking explicado: posição na cidade e lista do que falta, só para profissionais', async () => {
  const r = await pro.get('/api/me/ranking'); assert.equal(r.status, 200);
  assert.equal(r.body.ready, true); assert.ok(r.body.position >= 1 && r.body.total >= 1);
  assert.deepEqual(r.body.factors.map(f => f.key), ['cidade', 'plano', 'nota']);
  const wa = r.body.items.find(i => i.key === 'wa'); assert.equal(wa.done, true);
  assert.equal(r.body.items.find(i => i.key === 'avaliacoes').done, true, 'já tem a avaliação do teste acima');
  assert.equal((await cli.get('/api/me/ranking')).status, 403);
});
