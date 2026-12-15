'use strict';
/* v3.0.0: conta e senha, remarcar, calendário (.ics), resposta às avaliações, editar/pausar anúncio, denúncias, exportação CSV e notificações. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
process.env.RATE_LIMIT_WRITE = '5000'; process.env.RATE_LIMIT_READ = '5000'; // este arquivo faz centenas de escritas do mesmo IP em poucos segundos
const { boot, CPF } = require('./helpers');
let T, pro, cli, bia, adm, proRef, svcId, proId;
const signup = (c, o) => c.post('/api/auth/signup', { nome: 'Maria Silva', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'encontrar', papel: 'Cliente', ...o });
const addr = { rua: 'Rua A', num: '10', bairro: 'Centro', cidade: 'Curitiba', uf: 'PR', cep: '80000-000' };
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const book = async (who, d, time) => { const r = await who.post('/api/appointments', { pro: proRef, svc: svcId, date: d, time }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.id; };
const meetup = { mod: 'network', title: 'Meetup de verão', desc: 'Conversa e networking entre profissionais.', cat: 'Meetup', cidade: 'Curitiba', uf: 'PR', date: day(20) };

before(async () => {
  T = await boot(); pro = T.client(); cli = T.client(); bia = T.client(); adm = T.client();
  assert.equal((await signup(pro, { nome: 'Helena Duarte', doc: CPF[0], email: 'helena@x.com', obj: 'divulgar', papel: '' })).status, 200);
  assert.equal((await signup(cli, { nome: 'Ana Cliente', doc: CPF[1], email: 'ana@x.com' })).status, 200);
  assert.equal((await signup(bia, { nome: 'Bia Souza', doc: CPF[3], email: 'bia@x.com' })).status, 200);
  assert.equal((await signup(adm, { nome: 'Admin Geral', doc: CPF[2], email: 'adm@x.com' })).status, 200);
  await T.db.run(`UPDATE accounts SET role='admin' WHERE email='adm@x.com'`);
  const r = await pro.put('/api/me/setup', { ...addr, nomeProf: 'Helena Lash', spec: 'Lash Designer', doc: CPF[0], bio: 'Volume russo', atend: 'estudio', mesmo: true,
    services: [{ n: 'Volume russo', p: '260,00', d: 120 }], dias: [0, 1, 2, 3, 4, 5, 6], abre: '08:00', fecha: '20:00', pagto: ['Pix'], wa: '(41) 99999-0000', ig: '' });
  assert.equal(r.status, 200);
  const reg = await pro.post('/api/registration', { tipo: 'profissional', nome: 'Helena Lash', descricao: '', plan: 'profissional', cycle: 'mensal' });
  assert.equal(reg.status, 200);
  assert.equal((await adm.patch('/api/admin/registrations/' + reg.body.reg.id, { status: 'aprovado', pay_status: 'pago' })).status, 200);
  const p = (await cli.get('/api/pros')).body.items[0]; proRef = p.id; svcId = p.services[0].id; proId = +p.id.slice(1);
});
after(() => T.server.close());

test('conta: editar nome e telefone valida como no cadastro', async () => {
  assert.equal((await T.client().put('/api/me/account', { nome: 'Ana Maria', tel: '41999998888' })).status, 401);
  let r = await cli.put('/api/me/account', { nome: 'Ana', tel: '123' });
  assert.equal(r.status, 422); assert.ok(r.body.fields.nome && r.body.fields.tel);
  r = await cli.put('/api/me/account', { nome: 'Ana Clara Cliente', tel: '(41) 98888-7777' });
  assert.equal(r.status, 200); assert.equal(r.body.ok, true);
  const me = (await cli.get('/api/me')).body.account;
  assert.equal(me.nome, 'Ana Clara Cliente'); assert.equal(me.tel, '(41) 98888-7777'); assert.equal(me.hasPassword, true);
});

test('conta: trocar senha confere a atual, encerra as outras sessões e mantém a atual', async () => {
  const outro = T.client();
  assert.equal((await outro.post('/api/auth/login', { email: 'bia@x.com', senha: 'Senha@123' })).status, 200);
  assert.ok((await outro.get('/api/me')).body.account);
  let r = await bia.post('/api/me/password', { atual: 'errada@1', nova: 'Nova@12345' });
  assert.equal(r.status, 422); assert.ok(r.body.fields.atual);
  r = await bia.post('/api/me/password', { atual: 'Senha@123', nova: 'fraca' });
  assert.equal(r.status, 422); assert.ok(r.body.fields.nova);
  r = await bia.post('/api/me/password', { atual: 'Senha@123', nova: 'Senha@123' });
  assert.equal(r.status, 422); assert.ok(r.body.fields.nova);
  assert.equal((await bia.post('/api/me/password', { nova: 'Nova@12345' })).status, 422, 'sem a atual');
  assert.equal((await bia.post('/api/me/password', { atual: 'Senha@123', nova: 'Nova@12345' })).status, 200);
  assert.ok((await bia.get('/api/me')).body.account, 'a sessão atual continua');
  assert.equal((await outro.get('/api/me')).body.account, null, 'a outra sessão caiu');
  assert.equal((await T.client().post('/api/auth/login', { email: 'bia@x.com', senha: 'Senha@123' })).status, 401);
  assert.equal((await T.client().post('/api/auth/login', { email: 'bia@x.com', senha: 'Nova@12345' })).status, 200);
});

test('conta: senha atual errada várias vezes bloqueia por um tempo; conta social define a senha sem a atual', async () => {
  const c = T.client(); assert.equal((await signup(c, { nome: 'Carla Dias', doc: '71428793860', email: 'carla@x.com' })).status, 200);
  for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/me/password', { atual: 'x' + i, nova: 'Nova@12345' })).status, 422);
  assert.equal((await c.post('/api/me/password', { atual: 'Senha@123', nova: 'Nova@12345' })).status, 429);
  const d = T.client(); assert.equal((await signup(d, { nome: 'Dora Lima', doc: '16899535009', email: 'dora@x.com' })).status, 200);
  await T.db.run(`UPDATE accounts SET pw='!' WHERE email='dora@x.com'`);
  assert.equal((await d.get('/api/me')).body.account.hasPassword, false);
  assert.equal((await d.post('/api/me/password', { nova: 'fraca' })).status, 422);
  assert.equal((await d.post('/api/me/password', { nova: 'Nova@12345' })).status, 200);
  assert.equal((await d.get('/api/me')).body.account.hasPassword, true);
});

let a1, a1day;
test('remarcar: só a cliente, respeita conflitos e o limite de 3, volta para solicitado e avisa a profissional', async () => {
  a1day = day(3); const dayB = day(4);
  a1 = await book(cli, a1day, '09:00');
  const biaAppt = await book(bia, dayB, '09:00'); // ocupa 09:00–11:00 do dia B
  assert.equal((await pro.patch('/api/appointments/' + a1, { status: 'confirmado' })).status, 200);
  const url = `/api/appointments/${a1}/reschedule`;
  assert.equal((await pro.post(url, { date: dayB, time: '14:00' })).status, 404, 'profissional não remarca pela cliente');
  assert.equal((await bia.post(url, { date: dayB, time: '14:00' })).status, 404, 'outra cliente também não');
  assert.equal((await T.client().post(url, { date: dayB, time: '14:00' })).status, 401);
  assert.equal((await cli.post(url, { date: '2020-01-01', time: '10:00' })).status, 400, 'data no passado');
  assert.equal((await cli.post(url, { date: dayB, time: '25:00' })).status, 409, 'hora inválida');
  assert.equal((await cli.post(url, { date: a1day, time: '09:00' })).status, 422, 'igual ao atual');
  assert.equal((await cli.post(url, { date: dayB, time: '10:00' })).status, 409, 'conflita com outra cliente');
  let r = await cli.post(url, { date: a1day, time: '10:00' }); // sobrepõe o próprio horário antigo: permitido
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.deepEqual(r.body, { ok: true, status: 'solicitado' });
  let mine = (await cli.get('/api/appointments')).body.items.find(a => a.id === a1);
  assert.equal(mine.status, 'solicitado'); assert.equal(mine.time, '10:00');
  assert.ok((await pro.get('/api/notifications')).body.items.some(n => /remarcar/.test(n.text)));
  assert.equal((await cli.post(url, { date: dayB, time: '12:00' })).status, 200);
  assert.equal((await cli.post(url, { date: dayB, time: '15:00' })).status, 200);
  r = await cli.post(url, { date: dayB, time: '17:00' });
  assert.equal(r.status, 409); assert.match(r.body.error, /Limite/);
  assert.equal((await T.db.one('SELECT reschedules n FROM appointments WHERE id=?', a1)).n, 3);
  assert.equal((await cli.patch('/api/appointments/' + a1, { status: 'cancelado' })).status, 200);
  assert.equal((await cli.post(url, { date: dayB, time: '17:00' })).status, 409, 'cancelado não remarca');
  assert.ok(biaAppt);
});

test('calendário: .ics só para participantes e para agendamentos ativos', async () => {
  const id = await book(cli, day(6), '14:30');
  const r = await cli.get(`/api/appointments/${id}/ics`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/calendar/);
  assert.match(r.headers.get('content-disposition'), /attachment; filename="agendamento-\d+\.ics"/);
  assert.ok(r.text.startsWith('BEGIN:VCALENDAR\r\n') && r.text.includes('BEGIN:VEVENT') && r.text.includes(`UID:agendamento-${id}@hasbeauty`) && r.text.includes('TRIGGER:-P1D'));
  assert.match(r.text, /DTSTART:\d{8}T\d{6}Z/); assert.match(r.text, /DTEND:\d{8}T\d{6}Z/);
  assert.match(r.text, /SUMMARY:Volume russo/); assert.match(r.text, /LOCATION:Rua A\\, 10 - Centro - Curitiba - PR/);
  const s = r.text.match(/DTSTART:(\d{8}T\d{6})Z/)[1], e = r.text.match(/DTEND:(\d{8}T\d{6})Z/)[1];
  const t = x => Date.UTC(+x.slice(0, 4), +x.slice(4, 6) - 1, +x.slice(6, 8), +x.slice(9, 11), +x.slice(11, 13));
  assert.equal(t(e) - t(s), 120 * 60000, 'duração do serviço');
  assert.ok(r.text.split('\r\n').every(l => Buffer.byteLength(l) <= 75));
  assert.equal((await pro.get(`/api/appointments/${id}/ics`)).status, 200, 'a profissional também baixa');
  assert.equal((await bia.get(`/api/appointments/${id}/ics`)).status, 404);
  assert.equal((await T.client().get(`/api/appointments/${id}/ics`)).status, 401);
  assert.equal((await cli.get(`/api/appointments/${a1}/ics`)).status, 409, 'cancelado');
  assert.equal((await cli.get('/api/appointments/99999/ics')).status, 404);
  await cli.patch('/api/appointments/' + id, { status: 'cancelado' });
});

let rvId;
test('avaliações: a profissional responde, edita e apaga; a cliente é avisada; só a dona mexe', async () => {
  const id = await book(bia, day(7), '09:00');
  assert.equal((await pro.patch('/api/appointments/' + id, { status: 'confirmado' })).status, 200);
  await T.db.run(`UPDATE appointments SET date='2020-01-01' WHERE id=?`, id);
  assert.equal((await pro.patch('/api/appointments/' + id, { status: 'concluido' })).status, 200);
  assert.equal((await bia.post(`/api/appointments/${id}/review`, { nota: 4, texto: 'Gostei bastante' })).status, 200);
  let det = (await cli.get('/api/pros/' + proRef)).body;
  rvId = det.reviewList[0].id; assert.ok(rvId); assert.equal(det.reviewList[0].reply, null);
  const url = `/api/reviews/${rvId}/reply`;
  assert.equal((await cli.post(url, { texto: 'Obrigada!' })).status, 404, 'quem não é a dona');
  assert.equal((await T.client().post(url, { texto: 'x' })).status, 401);
  assert.equal((await pro.post(url, { texto: '   ' })).status, 422);
  assert.equal((await pro.post(url, { texto: 'a'.repeat(601) })).status, 422);
  assert.equal((await pro.post('/api/reviews/99999/reply', { texto: 'Oi' })).status, 404);
  const r = await pro.post(url, { texto: 'Obrigada pelo carinho, Bia!' });
  assert.equal(r.status, 200); assert.equal(r.body.reply.texto, 'Obrigada pelo carinho, Bia!');
  det = (await cli.get('/api/pros/' + proRef)).body;
  assert.equal(det.reviewList[0].reply.texto, 'Obrigada pelo carinho, Bia!'); assert.ok(det.reviewList[0].reply.at);
  assert.ok((await bia.get('/api/notifications')).body.items.some(n => /respondeu à sua avaliação/.test(n.text)));
  const antes = (await bia.get('/api/notifications')).body.items.length;
  assert.equal((await pro.post(url, { texto: 'Editada: obrigada!' })).status, 200);
  assert.equal((await bia.get('/api/notifications')).body.items.length, antes, 'editar não avisa de novo');
  assert.equal((await cli.get('/api/pros/' + proRef)).body.reviewList[0].reply.texto, 'Editada: obrigada!');
  assert.equal((await bia.del(url)).status, 404);
  assert.equal((await pro.del(url)).status, 200);
  assert.equal((await cli.get('/api/pros/' + proRef)).body.reviewList[0].reply, null);
  assert.equal((await pro.post(url, { texto: 'Resposta final' })).status, 200);
  const adminRv = (await adm.get('/api/admin/reviews')).body.items[0];
  assert.equal(adminRv.reply_text, 'Resposta final');
});

test('anúncios: editar (reanálise só se título/descrição mudarem), pausar e reativar', async () => {
  let r = await cli.post('/api/listings', meetup); assert.equal(r.status, 200); const id = r.body.id;
  assert.equal((await cli.get('/api/listings/mine')).body.items[0].paused, false);
  assert.equal((await bia.put('/api/listings/' + id, meetup)).status, 404, 'não é o dono');
  assert.equal((await T.client().put('/api/listings/' + id, meetup)).status, 401);
  assert.equal((await cli.put('/api/listings/' + id, { ...meetup, mod: 'eventos' })).status, 422, 'não troca o tipo');
  r = await cli.put('/api/listings/' + id, { ...meetup, title: 'x', cat: 'Inexistente' });
  assert.equal(r.status, 422); assert.ok(r.body.fields.title && r.body.fields.cat);
  assert.equal((await cli.put('/api/listings/' + id, { ...meetup, date: '2020-01-01' })).status, 422, 'data nova no passado');
  assert.equal((await cli.put('/api/listings/l99999', meetup)).status, 404);
  r = await cli.put('/api/listings/' + id, { ...meetup, title: 'Meetup de verão 2' });
  assert.deepEqual(r.body, { ok: true, status: 'pendente' });
  assert.equal((await adm.patch('/api/admin/listings/' + id, { status: 'aprovado' })).status, 200);
  assert.equal((await cli.get('/api/network')).body.meetups.length, 1);
  r = await cli.put('/api/listings/' + id, { ...meetup, title: 'Meetup de verão 2', tags: ['lash'] });
  assert.deepEqual(r.body, { ok: true, status: 'aprovado' }, 'só as tags mudaram');
  r = await cli.put('/api/listings/' + id, { ...meetup, title: 'Meetup de verão 3' });
  assert.equal(r.body.status, 'pendente'); assert.equal((await cli.get('/api/network')).body.meetups.length, 0);
  await adm.patch('/api/admin/listings/' + id, { status: 'aprovado' });
  assert.equal((await cli.get('/api/network')).body.meetups[0].title, 'Meetup de verão 3');
  /* pausar */
  assert.equal((await bia.post(`/api/listings/${id}/pause`, { on: true })).status, 404);
  assert.equal((await cli.post(`/api/listings/${id}/pause`, { on: 'sim' })).status, 400);
  assert.deepEqual((await cli.post(`/api/listings/${id}/pause`, { on: true })).body, { ok: true, paused: true });
  assert.equal((await cli.get('/api/network')).body.meetups.length, 0, 'pausado some da lista pública');
  assert.equal((await cli.get('/api/radar')).body.items.length, 0);
  assert.equal((await bia.post(`/api/listings/${id}/interest`)).status, 404, 'sem interesse em anúncio pausado');
  const mine = (await cli.get('/api/listings/mine')).body.items[0]; assert.equal(mine.paused, true); assert.equal(mine.status, 'aprovado');
  assert.equal((await adm.get('/api/admin/listings')).body.items.find(l => l.id === id).paused, true, 'o admin enxerga');
  assert.equal((await cli.post(`/api/listings/${id}/pause`, { on: false })).status, 200);
  assert.equal((await cli.get('/api/network')).body.meetups.length, 1);
  /* anúncio recusado volta para análise ao ser editado */
  await adm.patch('/api/admin/listings/' + id, { status: 'recusado' });
  assert.equal((await cli.put('/api/listings/' + id, { ...meetup, title: 'Meetup de verão 3' })).body.status, 'pendente');
});

test('denúncias: validação, autorização, dedupe e fila do admin', async () => {
  const rep = (who, b) => who.post('/api/reports', { motivo: 'spam', ...b });
  assert.equal((await T.client().post('/api/reports', { tipo: 'perfil', ref: proRef, motivo: 'spam' })).status, 401);
  assert.equal((await rep(cli, { tipo: 'banana', ref: proRef })).status, 422);
  assert.equal((await rep(cli, { tipo: 'perfil', ref: proRef, motivo: 'chato' })).status, 422);
  assert.equal((await rep(cli, { tipo: 'perfil', ref: 'xx' })).status, 422);
  assert.equal((await rep(cli, { tipo: 'perfil', ref: 'l5' })).status, 422, 'prefixo errado');
  assert.equal((await rep(cli, { tipo: 'perfil', ref: proRef, detalhe: 'a'.repeat(501) })).status, 422);
  assert.equal((await rep(pro, { tipo: 'perfil', ref: proRef })).status, 400, 'não denuncia a si mesma');
  assert.equal((await rep(cli, { tipo: 'perfil', ref: 'p99999' })).status, 404);
  assert.equal((await rep(cli, { tipo: 'post', ref: 123 })).status, 404);
  let r = await rep(cli, { tipo: 'perfil', ref: proRef, motivo: 'golpe', detalhe: 'Pediu pagamento adiantado' });
  assert.equal(r.status, 200); const rid = r.body.id;
  assert.equal((await rep(cli, { tipo: 'perfil', ref: proRef })).status, 409, 'dedupe');
  assert.equal((await rep(bia, { tipo: 'perfil', ref: proRef })).status, 200, 'outra pessoa pode denunciar o mesmo alvo');
  assert.equal((await cli.get('/api/admin/reports')).status, 403);
  assert.equal((await cli.patch('/api/admin/reports/' + rid, { status: 'descartada' })).status, 403);
  const list = (await adm.get('/api/admin/reports?status=aberta')).body;
  assert.equal(list.counts.aberta, 2); assert.equal(list.items.length, 2);
  const it = list.items.find(x => x.id === rid);
  assert.equal(it.tipo, 'perfil'); assert.equal(it.ref, proRef); assert.equal(it.motivo, 'golpe'); assert.equal(it.reporter.nome, 'Ana Clara Cliente');
  assert.equal(it.alvo.existe, true); assert.equal(it.alvo.label, 'Helena Lash');
  assert.equal((await adm.get('/api/admin/overview')).body.reports, 2);
  assert.equal((await adm.patch('/api/admin/reports/' + rid, {})).status, 400);
  assert.equal((await adm.patch('/api/admin/reports/' + rid, { status: 'xx' })).status, 400);
  assert.equal((await adm.patch('/api/admin/reports/' + rid, { acao: 'apagar' })).status, 400);
  assert.equal((await adm.patch('/api/admin/reports/' + rid, { status: 'descartada', acao: 'remover' })).status, 422);
  assert.equal((await adm.patch('/api/admin/reports/99999', { status: 'descartada' })).status, 404);
  assert.equal((await adm.patch('/api/admin/reports/' + rid, { status: 'descartada' })).status, 200);
  const all = (await adm.get('/api/admin/reports')).body;
  assert.deepEqual(all.counts, { aberta: 1, resolvida: 0, descartada: 1 }); assert.equal(all.items[0].status, 'aberta', 'abertas primeiro');
  assert.equal((await rep(cli, { tipo: 'perfil', ref: proRef })).status, 200, 'depois de descartada pode denunciar de novo');
});

test('denúncias: remover conteúdo (pergunta, resposta, anúncio, publicação, avaliação, mensagem) e suspender perfil', async () => {
  const rep = (who, b) => who.post('/api/reports', { motivo: 'ofensivo', ...b });
  const openId = async (tipo) => (await adm.get('/api/admin/reports?status=aberta')).body.items.find(x => x.tipo === tipo).id;
  /* pergunta e resposta do Network */
  const tid = (await bia.post('/api/threads', { q: 'Qual cola vocês usam no volume?', tag: 'Geral' })).body.id;
  assert.equal((await pro.post(`/api/threads/${tid}/replies`, { body: 'Resposta indevida aqui.' })).status, 200);
  const replyId = (await T.db.one('SELECT id FROM replies LIMIT 1')).id;
  assert.equal((await rep(cli, { tipo: 'resposta', ref: replyId })).status, 200);
  assert.equal((await rep(pro, { tipo: 'resposta', ref: replyId })).status, 400, 'a autora não denuncia a própria resposta');
  let r = await adm.patch('/api/admin/reports/' + await openId('resposta'), { acao: 'remover' });
  assert.deepEqual(r.body, { ok: true, status: 'resolvida' });
  assert.equal((await cli.get('/api/threads/' + tid)).body.replies.length, 0);
  assert.equal((await rep(cli, { tipo: 'thread', ref: tid })).status, 200);
  assert.equal((await adm.patch('/api/admin/reports/' + await openId('thread'), { acao: 'remover' })).status, 200);
  assert.equal((await cli.get('/api/threads/' + tid)).status, 404);
  assert.ok((await bia.get('/api/notifications')).body.items.some(n => /removida após uma denúncia/.test(n.text)));
  /* anúncio: fica oculto e recusado */
  const lid = (await bia.post('/api/listings', { ...meetup, title: 'Meetup golpe' })).body.id;
  await adm.patch('/api/admin/listings/' + lid, { status: 'aprovado' });
  assert.equal((await rep(cli, { tipo: 'anuncio', ref: lid, motivo: 'golpe' })).status, 200);
  assert.equal((await rep(bia, { tipo: 'anuncio', ref: lid })).status, 400);
  assert.equal((await adm.patch('/api/admin/reports/' + await openId('anuncio'), { acao: 'remover' })).status, 200);
  assert.equal((await cli.get('/api/network')).body.meetups.length, 0);
  const row = await T.db.one('SELECT hidden, status FROM listings WHERE id=?', +lid.slice(1));
  assert.equal(row.hidden, 1); assert.equal(row.status, 'recusado');
  /* publicação */
  await T.db.run(`INSERT INTO posts(account_id,texto,photo,created_at) VALUES(?,?,?,?)`, proId, 'Post ofensivo', '', new Date().toISOString());
  const postId = (await T.db.one('SELECT id FROM posts LIMIT 1')).id;
  assert.equal((await rep(cli, { tipo: 'post', ref: postId })).status, 200);
  assert.equal((await adm.patch('/api/admin/reports/' + await openId('post'), { acao: 'remover' })).status, 200);
  assert.equal((await T.db.one('SELECT COUNT(*) n FROM posts')).n, 0);
  /* avaliação: a profissional denuncia, o admin remove; some do perfil */
  assert.equal((await rep(bia, { tipo: 'avaliacao', ref: rvId })).status, 400, 'a autora não denuncia a própria avaliação');
  assert.equal((await rep(pro, { tipo: 'avaliacao', ref: rvId, motivo: 'falso' })).status, 200);
  assert.equal((await adm.patch('/api/admin/reports/' + await openId('avaliacao'), { acao: 'remover' })).status, 200);
  assert.equal((await cli.get('/api/pros/' + proRef)).body.reviewList.length, 0);
  assert.equal((await rep(pro, { tipo: 'avaliacao', ref: rvId })).status, 404, 'avaliação removida não existe mais para denúncia');
  /* mensagem: só quem participa da conversa denuncia */
  const cv = (await cli.post('/api/conversations', { to: proId })).body.id;
  const m = await cli.post(`/api/conversations/${cv}/messages`, { body: 'mensagem abusiva' }); assert.equal(m.status, 200);
  const msgId = (await T.db.one('SELECT id FROM messages LIMIT 1')).id;
  assert.equal((await rep(bia, { tipo: 'mensagem', ref: msgId })).status, 404, 'quem não participa');
  assert.equal((await rep(cli, { tipo: 'mensagem', ref: msgId })).status, 400, 'a autora');
  assert.equal((await rep(pro, { tipo: 'mensagem', ref: msgId })).status, 200);
  assert.equal((await adm.patch('/api/admin/reports/' + await openId('mensagem'), { acao: 'remover' })).status, 200);
  assert.equal((await T.db.one('SELECT COUNT(*) n FROM messages')).n, 0);
  /* conteúdo já apagado: não dá para remover de novo */
  const dead = (await T.db.one(`SELECT id FROM reports WHERE tipo='thread'`)).id;
  assert.equal((await adm.patch('/api/admin/reports/' + dead, { acao: 'remover' })).status, 404);
  /* perfil: suspende o cadastro; outros perfis sem cadastro e administradoras não */
  assert.equal((await rep(bia, { tipo: 'perfil', ref: proRef })).status, 409, 'já há uma denúncia aberta deste perfil pela Bia');
  const open = await openId('perfil');
  assert.equal((await adm.patch('/api/admin/reports/' + open, { acao: 'remover' })).status, 200);
  assert.equal((await pro.get('/api/me')).body.reg.status, 'suspenso');
  assert.ok((await pro.get('/api/notifications')).body.items.some(n => /suspenso após uma denúncia/.test(n.text)));
  const left = (await adm.get('/api/admin/reports?status=aberta')).body.items.filter(x => x.tipo === 'perfil');
  assert.equal(left.length, 0, 'as outras denúncias do mesmo perfil foram resolvidas junto');
  assert.equal((await adm.get('/api/admin/overview')).body.reports, 0);
  assert.equal((await T.client().get('/api/admin/export/registrations.csv')).status, 401);
});

test('admin: motivo ao recusar/suspender vai na notificação; exportação CSV neutraliza fórmulas', async () => {
  const regId = (await pro.get('/api/me')).body.reg.id;
  assert.equal((await adm.patch('/api/admin/registrations/' + regId, { status: 'recusado', motivo: 'Documento ilegível' })).status, 200);
  assert.ok((await pro.get('/api/notifications')).body.items.some(n => /recusado\. Revise os dados e envie novamente\. Motivo: Documento ilegível/.test(n.text)));
  assert.equal((await adm.patch('/api/admin/registrations/' + regId, { status: 'suspenso', motivo: 'm'.repeat(400) })).status, 200);
  const txt = (await pro.get('/api/notifications')).body.items.find(n => /suspenso\./.test(n.text)).text;
  assert.ok(txt.endsWith('m'.repeat(300)) && !txt.endsWith('m'.repeat(301)), 'motivo limitado a 300');
  assert.equal((await adm.patch('/api/admin/registrations/' + regId, { status: 'aprovado', motivo: 'ignorado' })).status, 200);
  assert.ok(!(await pro.get('/api/notifications')).body.items.some(n => /aprovado.*Motivo/.test(n.text)));
  await T.db.run(`UPDATE registrations SET nome=? WHERE id=?`, '=HYPERLINK("http://x")', regId);
  assert.equal((await cli.get('/api/admin/export/registrations.csv')).status, 403);
  const r = await adm.get('/api/admin/export/registrations.csv');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/csv/); assert.match(r.headers.get('content-disposition'), /attachment; filename="cadastros-\d{4}-\d{2}-\d{2}\.csv"/);
  assert.ok(r.text.startsWith('﻿"ID";"Tipo";"Nome"'));
  assert.ok(r.text.includes(`"'=HYPERLINK(""http://x"")"`), r.text);
  assert.ok(r.text.includes('"helena@x.com"') && r.text.includes('"Helena Duarte"'));
  assert.equal(r.text.trim().split('\r\n').length, 2);
});

test('notificações: marcar uma como lida e limpar as lidas', async () => {
  await T.db.run(`DELETE FROM notifications WHERE account_id=?`, proId);
  for (const t of ['um', 'dois', 'três']) await T.db.run(`INSERT INTO notifications(account_id,kind,text,link,read,created_at) VALUES(?,?,?,?,0,?)`, proId, 'x', t, '', new Date().toISOString());
  const ids = (await pro.get('/api/notifications')).body.items.map(n => n.id);
  assert.equal(ids.length, 3);
  assert.equal((await cli.post(`/api/notifications/${ids[0]}/read`)).status, 404, 'de outra conta');
  assert.equal((await pro.post('/api/notifications/99999/read')).status, 404);
  assert.equal((await T.client().post(`/api/notifications/${ids[0]}/read`)).status, 401);
  assert.equal((await pro.post(`/api/notifications/${ids[0]}/read`)).status, 200);
  assert.equal((await pro.get('/api/counters')).body.notif, 2);
  assert.equal((await cli.del('/api/notifications')).status, 200, 'só as lidas da própria conta');
  const d = await pro.del('/api/notifications');
  assert.equal(d.status, 200); assert.equal(d.body.removed, 1);
  assert.equal((await pro.get('/api/notifications')).body.items.length, 2);
  assert.equal((await pro.get('/api/counters')).body.notif, 2, 'as não lidas ficam');
  assert.equal((await T.client().del('/api/notifications')).status, 401);
});
