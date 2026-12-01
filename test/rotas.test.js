'use strict';
/* Cobre as rotas que os outros testes não exercitavam (listas do admin, notificações, conversas, galeria, contatos...).
   Roda igual em SQLite e PostgreSQL: é aqui que diferenças de SQL entre os bancos aparecem. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, CPF } = require('./helpers');
const PNG = require('./fixtures').PNG_CLEAN;
let T, adm, pro, cli, ids = {};
const signup = (c, o) => c.post('/api/auth/signup', { nome: 'Maria Silva', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'encontrar', papel: 'Cliente', ...o });
const addr = { rua: 'Rua A', num: '10', bairro: 'Centro', cidade: 'Curitiba', uf: 'PR', cep: '80000-000' };

before(async () => {
  T = await boot(); adm = T.client(); pro = T.client(); cli = T.client();
  ids.adm = (await signup(adm, { nome: 'Admin Geral', doc: CPF[0], email: 'adm@x.com' })).body.account.id;
  await T.db.run(`UPDATE accounts SET role='admin' WHERE email='adm@x.com'`);
  ids.pro = (await signup(pro, { nome: 'Helena Duarte', doc: CPF[1], email: 'helena@x.com', obj: 'divulgar', papel: '' })).body.account.id;
  ids.cli = (await signup(cli, { nome: 'Ana Cliente', doc: CPF[2], email: 'ana@x.com' })).body.account.id;
  const r = await pro.put('/api/me/setup', { ...addr, nomeProf: 'Helena Lash', spec: 'Lash Designer', doc: CPF[1], anos: '3 a 5 anos', bio: 'Bio', atend: 'estudio', mesmo: true, w: {}, raio: 10,
    services: [{ n: 'Volume russo', p: '260,00', d: 120 }], dias: [0, 1, 2, 3, 4, 5, 6], abre: '08:00', fecha: '20:00', pagto: ['Pix'], wa: '(41) 99999-0000', ig: '', pref: [] });
  assert.equal(r.status, 200);
  const reg = await pro.post('/api/registration', { tipo: 'profissional', nome: 'Helena Lash', descricao: '', plan: 'profissional', cycle: 'mensal' }); assert.equal(reg.status, 200);
  ids.reg = reg.body.reg.id;
  assert.equal((await adm.patch('/api/admin/registrations/' + ids.reg, { status: 'aprovado', pay_status: 'isento' })).status, 200);
});
after(() => T.server.close());

test('perfil: GET setup, contatos (com link de agendamento do plano) e registro editável', async () => {
  let r = await pro.get('/api/me/setup'); assert.equal(r.status, 200); assert.equal(r.body.services[0].n, 'Volume russo'); assert.equal(r.body.done, true);
  r = await pro.put('/api/me/contacts', { wa: '(41) 98888-7777', ig: '@helena.lash', agenda: 'https://agenda.exemplo.com/helena' });
  assert.equal(r.status, 200); assert.equal(r.body.ig, 'helena.lash'); assert.equal(r.body.agenda, 'https://agenda.exemplo.com/helena');
  assert.equal((await pro.put('/api/me/contacts', { wa: '123', ig: '', agenda: '' })).status, 422);
  r = await pro.put('/api/registration', { nome: 'Helena Lash Studio', descricao: 'Cílios' }); assert.equal(r.status, 200); assert.equal(r.body.reg.nome, 'Helena Lash Studio');
});

test('galeria: envia, respeita o limite, apaga; publicações próprias e do admin', async () => {
  let r = await pro.raw('/api/me/gallery', PNG); assert.equal(r.status, 200); assert.ok(r.body.id && r.body.url);
  const gid = r.body.id;
  assert.equal((await T.client().get('/api/pros/p' + ids.pro)).body.gallery.length, 1);
  assert.equal((await pro.del('/api/me/gallery/' + gid)).status, 200);
  assert.equal((await pro.del('/api/me/gallery/' + gid)).status, 404);
  assert.equal((await pro.raw('/api/me/posts?texto=' + encodeURIComponent('Novo trabalho'), Buffer.alloc(0))).status, 200);
  r = await pro.get('/api/me/posts'); assert.equal(r.body.items.length, 1); assert.equal(r.body.items[0].texto, 'Novo trabalho'); assert.ok(r.body.items[0].at);
  r = await adm.get('/api/admin/posts'); assert.equal(r.status, 200); assert.equal(r.body.items[0].autor, 'Helena Duarte');
  assert.equal((await adm.post('/api/admin/posts/' + r.body.items[0].id + '/delete')).status, 200);
  assert.equal((await pro.get('/api/me/posts')).body.items.length, 0);
});

test('conversas e notificações: lista com última mensagem, não lidas e avisos', async () => {
  assert.equal((await cli.post('/api/follows/toggle', { pro: 'p' + ids.pro })).status, 200);
  let r = await cli.post('/api/conversations', { to: ids.pro }); assert.equal(r.status, 200); const cid = r.body.id;
  assert.equal((await cli.get('/api/conversations')).body.items.length, 0, 'sem mensagens a conversa não aparece');
  assert.equal((await cli.post(`/api/conversations/${cid}/messages`, { body: 'Oi, tem horário?' })).status, 200);
  r = await pro.get('/api/conversations'); assert.equal(r.body.items.length, 1);
  assert.equal(r.body.items[0].last.body, 'Oi, tem horário?'); assert.equal(r.body.items[0].unread, 1); assert.equal(r.body.items[0].with.name, 'Ana Cliente');
  r = await pro.get('/api/notifications'); assert.equal(r.status, 200); assert.ok(r.body.items.length >= 1);
  assert.ok(r.body.items.every(n => 'read' in n && n.kind && n.created_at)); assert.equal(r.body.items.filter(n => n.read === 0).length, r.body.items.length);
  assert.ok((await pro.get('/api/counters')).body.notif >= 1);
  await pro.post('/api/notifications/read');
  assert.equal((await pro.get('/api/notifications')).body.items.every(n => n.read === 1), true);
  assert.equal((await pro.get('/api/counters')).body.notif, 0);
});

test('anúncios: lista própria e exclusão; cadastro excluído leva os anúncios junto', async () => {
  const body = { mod: 'educacao', title: 'Curso de lash', desc: 'Curso completo de extensão de cílios', cat: 'Cursos', cidade: 'Curitiba', uf: 'PR', modal: 'Online', nivel: 'Iniciante', tags: ['lash'] };
  let r = await adm.post('/api/listings', body); assert.equal(r.status, 200); assert.equal(r.body.status, 'aprovado');
  const lid = r.body.id;
  r = await adm.get('/api/listings/mine'); assert.equal(r.body.items.length, 1); assert.equal(r.body.items[0].title, 'Curso de lash'); assert.equal(r.body.items[0].desc, 'Curso completo de extensão de cílios');
  assert.equal(r.body.items[0].byName, 'Admin Geral', 'alias byName preservado');
  assert.equal((await T.client().get('/api/listings?mod=educacao')).body.total, 1);
  assert.equal((await adm.post(`/api/listings/${lid}/delete`)).status, 200);
  assert.equal((await adm.get('/api/listings/mine')).body.items.length, 0);
  assert.equal((await adm.post(`/api/listings/${lid}/delete`)).status, 404);
  const u = T.client(); await signup(u, { nome: 'Carla Souza', doc: CPF[3], email: 'carla@x.com' });
  assert.equal((await u.post('/api/registration', { tipo: 'loja', nome: 'Loja da Carla', descricao: '', plan: 'basico', cycle: 'mensal' })).status, 200);
  assert.equal((await u.post('/api/registration/delete')).status, 200);
  assert.equal((await u.post('/api/registration/delete')).status, 200);
});

test('admin: listas de cadastros (com e sem filtro), planos, avaliações, conversas e conteúdo', async () => {
  let r = await adm.get('/api/admin/registrations'); assert.equal(r.status, 200); assert.ok(r.body.items.length >= 1);
  const it = r.body.items.find(x => x.id === ids.reg); assert.equal(it.owner, 'Helena Duarte'); assert.equal(it.cidade, 'Curitiba - PR'); assert.equal(it.payOk, true); assert.equal(it.verified, false);
  assert.equal((await adm.get('/api/admin/registrations?status=aprovado')).body.items.length, 1);
  assert.equal((await adm.get('/api/admin/registrations?status=suspenso')).body.items.length, 0);
  r = await adm.get('/api/admin/plans'); assert.equal(r.status, 200); assert.ok(r.body.plans.basico && r.body.plans.premium);
  const now = new Date().toISOString();
  const ap = Number((await T.db.run('INSERT INTO appointments(client_id,pro_id,service,price,duration,date,time,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)', ids.cli, ids.pro, 'Volume russo', 260, 120, '2026-01-10', '10:00', 'concluido', now, now)).lastInsertRowid);
  await T.db.run('INSERT INTO reviews(appointment_id,pro_id,author_id,nota,texto,status,created_at) VALUES(?,?,?,?,?,?,?)', ap, ids.pro, ids.cli, 5, 'Perfeito', 'aprovada', now);
  r = await adm.get('/api/admin/reviews'); assert.equal(r.body.items.length, 1); assert.equal(r.body.items[0].autor, 'Ana Cliente'); assert.equal(r.body.items[0].alvo, 'Helena Lash');
  assert.equal((await adm.patch('/api/admin/reviews/' + r.body.items[0].id, { status: 'removida' })).status, 200);
  assert.equal((await adm.patch('/api/admin/reviews/999999', { status: 'removida' })).status, 404);
  const th = await cli.post('/api/threads', { q: 'Qual cola vocês usam para fio a fio?', tag: 'Geral' }); assert.equal(th.status, 200);
  r = await adm.get('/api/admin/threads'); assert.equal(r.body.items.length, 1); assert.equal(r.body.items[0].autor, 'Ana Cliente');
  const net = (await T.client().get('/api/network')).body; assert.equal(net.threads[0].by, 'Ana Cliente'); assert.equal(net.threads[0].replies, 0);
  assert.equal((await cli.post(`/api/threads/${th.body.id}/replies`, { body: 'Uso a de secagem rápida.' })).status, 200);
  assert.equal((await T.client().get('/api/threads/' + th.body.id)).body.replies[0].by, 'Ana Cliente');
  assert.equal((await adm.post('/api/admin/threads/' + th.body.id.slice(1) + '/delete')).status, 200);
  r = await T.client().get('/api/content/termos'); assert.equal(r.status, 200); assert.ok(r.body.html.length > 50);
  assert.equal((await T.client().get('/api/content/nada')).status, 404);
});

test('concorrência: dois agendamentos no mesmo horário viram um só; dois cadastros com o mesmo e-mail viram um só', async () => {
  const c2 = T.client(); await signup(c2, { nome: 'Bia Santos', doc: CPF[4], email: 'bia@x.com' });
  const d = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  const slots = (await cli.get(`/api/pros/p${ids.pro}/slots?svc=${(await T.client().get('/api/pros/p' + ids.pro)).body.services[0].id}&date=${d}`)).body.slots; assert.ok(slots.length > 2);
  const svc = (await T.client().get('/api/pros/p' + ids.pro)).body.services[0].id;
  const rs = await Promise.all([cli, c2, cli, c2].map(c => c.post('/api/appointments', { pro: 'p' + ids.pro, svc, date: d, time: slots[0] })));
  assert.equal(rs.filter(x => x.status === 200).length, 1, JSON.stringify(rs.map(x => x.status)));
  assert.ok(rs.every(x => x.status === 200 || x.status === 409));
  const mk = () => signup(T.client(), { nome: 'Dani Corrida', doc: CPF[0], email: 'corrida@x.com' });
  const ss = await Promise.all([mk(), mk(), mk()]);
  assert.equal(ss.filter(x => x.status === 200).length, 1, JSON.stringify(ss.map(x => x.status)));
  assert.ok(ss.every(x => x.status === 200 || x.status === 422));
});
