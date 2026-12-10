'use strict';
process.env.DB_TX_TIMEOUT_MS = '1500';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, CPF } = require('./helpers');
const PNG = require('./fixtures').PNG_CLEAN;
let T;
const addr = { rua: 'Rua A', num: '10', bairro: 'Centro', cidade: 'Curitiba', uf: 'PR', cep: '80000-000' };
const signup = (c, o) => c.post('/api/auth/signup', { nome: 'Maria Silva', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'encontrar', papel: 'Cliente', ...o });
before(async () => { T = await boot(); });
after(() => T.server.close());
const proSetup = async (email, doc) => {
  const c = T.client();
  assert.equal((await signup(c, { doc, email, obj: 'divulgar', papel: '' })).status, 200);
  const r = await c.put('/api/me/setup', { ...addr, nomeProf: 'Paula Studio', spec: 'Lash Designer', doc, anos: '3', bio: '', atend: 'estudio', mesmo: true, w: {}, raio: 10, dias: [1, 2, 3], abre: '09:00', fecha: '18:00', pagto: ['Pix'], wa: '41999998888', ig: '', pref: [], services: [{ n: 'Fio a fio', p: 80, d: 90 }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return c;
};

/* ---------- senha / login ---------- */
test('login: entrar com a senha certa muitas vezes nunca é barrado (só falhas contam)', async () => {
  const c = T.client(); await signup(c, { doc: CPF[0], email: 'varias@x.com' });
  for (let i = 0; i < 25; i++) assert.equal((await T.client().post('/api/auth/login', { email: 'varias@x.com', senha: 'Senha@123' })).status, 200, 'login ' + (i + 1));
});
test('login: acertar a senha zera as falhas anteriores daquela conta', async () => {
  const c = T.client();
  for (let i = 0; i < 7; i++) assert.equal((await c.post('/api/auth/login', { email: 'varias@x.com', senha: 'errada@1' })).status, 401);
  assert.equal((await c.post('/api/auth/login', { email: 'varias@x.com', senha: 'Senha@123' })).status, 200);
  for (let i = 0; i < 7; i++) assert.equal((await c.post('/api/auth/login', { email: 'varias@x.com', senha: 'errada@1' })).status, 401, 'contagem recomeçou');
  assert.equal((await c.post('/api/auth/login', { email: 'varias@x.com', senha: 'Senha@123' })).status, 200);
});
test('login: espaço sobrando no começo/fim da senha (teclado do celular) não impede a entrada', async () => {
  const c = T.client();
  assert.equal((await c.post('/api/auth/login', { email: 'varias@x.com', senha: 'Senha@123 ' })).status, 200);
  assert.equal((await c.post('/api/auth/login', { email: 'VARIAS@x.com ', senha: ' Senha@123' })).status, 200);
  assert.equal((await c.post('/api/auth/login', { email: 'varias@x.com', senha: 'Senha@124' })).status, 401);
});

/* ---------- banco ---------- */
test('SQLite: BEGIN que falha não trava o banco para sempre', async () => {
  const db = T.db; if (db.driver !== 'sqlite') return;
  db.raw().exec('BEGIN'); // faz o BEGIN IMMEDIATE do tx() falhar ("transação dentro de transação")
  await assert.rejects(() => db.tx(async () => {}));
  db.raw().exec('ROLLBACK');
  assert.ok(await Promise.race([db.one('SELECT 1 AS x'), new Promise(r => setTimeout(() => r(null), 2000))]), 'o banco continua respondendo');
  await db.tx(async () => { await db.one('SELECT 1'); });
});
test('SQLite: transação que trava é desfeita no tempo limite e o banco volta a responder', async () => {
  const db = T.db; if (db.driver !== 'sqlite') return;
  await assert.rejects(() => db.tx(async () => { await db.run("INSERT INTO job_marks(key,at) VALUES('trava','x')"); await new Promise(r => setTimeout(r, 4000)); }), /demorou demais/);
  assert.equal(await db.one("SELECT 1 AS x FROM job_marks WHERE key='trava'"), undefined, 'o que ela escreveu foi desfeito');
});
test('SQLite: escrita de outra requisição não entra na transação aberta (nem some se ela der ROLLBACK)', async () => {
  const db = T.db; if (db.driver !== 'sqlite') return;
  const t = db.tx(async () => { await db.run("INSERT INTO job_marks(key,at) VALUES('dentro','x')"); await new Promise(r => setTimeout(r, 60)); throw new Error('desfaz'); }).catch(() => {});
  await new Promise(r => setTimeout(r, 10));
  const fora = db.run("INSERT INTO job_marks(key,at) VALUES('fora','x')");
  await Promise.all([t, fora]);
  assert.ok(await db.one("SELECT 1 AS x FROM job_marks WHERE key='fora'"), 'a escrita de fora ficou');
  assert.equal(await db.one("SELECT 1 AS x FROM job_marks WHERE key='dentro'"), undefined, 'a de dentro foi desfeita');
});
test('backup e checkpoint esperam a vez (não rodam no meio de uma transação)', async () => {
  const jobs = require('../lib/jobs'), db = T.db; if (db.driver !== 'sqlite') return;
  const t = db.tx(async () => { await db.one('SELECT 1'); await new Promise(r => setTimeout(r, 80)); });
  await new Promise(r => setTimeout(r, 10));
  await jobs.runAll(); await t; // não lança nem deixa a conexão presa
  assert.ok(await db.one('SELECT 1 AS x'));
});

/* ---------- publicações ---------- */
let PA;
test('publicação: texto longo com acentos e emojis vai no corpo (antes estourava o cabeçalho da URL)', async () => {
  const pc = PA = await proSetup('pub1@x.com', CPF[3]);
  const texto = 'Promoção de verão ☀️ ação ççã '.repeat(30).slice(0, 1000).trim();
  const r = await pc.post('/api/me/posts', { texto, k: 'k-longo' });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.texto, texto);
  assert.equal((await pc.post('/api/me/posts', { texto: 'x'.repeat(1001) })).status, 422);
  assert.equal((await pc.post('/api/me/posts', { texto: '   ' })).status, 422);
});
test('publicação: a mesma chave enviada duas vezes (toque duplo / rede) vira uma só', async () => {
  const pc = PA;
  const [a, b] = await Promise.all([pc.post('/api/me/posts', { texto: 'Olá', k: 'dup-1' }), pc.post('/api/me/posts', { texto: 'Olá', k: 'dup-1' })]);
  assert.equal(a.status, 200); assert.equal(b.status, 200); assert.equal(a.body.id, b.body.id);
  assert.equal((await pc.post('/api/me/posts', { texto: 'Olá', k: 'dup-1' })).body.id, a.body.id);
  assert.equal((await pc.get('/api/me/posts')).body.items.filter(p => p.texto === 'Olá').length, 1);
});
test('publicação: foto em base64, edição (texto, trocar e tirar a foto) e aviso às seguidoras em um INSERT', async () => {
  const pc = await proSetup('pub3@x.com', '11144477735'), fan = T.client();
  await signup(fan, { doc: '39053344705', email: 'fan@x.com' });
  const proId = 'p' + (await pc.get('/api/me')).body.account.id;
  assert.equal((await fan.post('/api/follows/toggle', { pro: proId })).status, 200);
  let r = await pc.post('/api/me/posts', { texto: 'Com foto', foto: 'data:image/png;base64,' + PNG.toString('base64'), k: 'f1' });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.match(r.body.photo, /^\/uploads\/[a-f0-9]{32}\.(png|webp)$/);
  const id = r.body.id, old = r.body.photo;
  assert.ok((await fan.get('/api/notifications')).body.items.some(n => /nova publicação/.test(n.text)), 'seguidora foi avisada');
  r = await pc.put('/api/me/posts/' + id, { texto: 'Texto novo' }); assert.equal(r.status, 200); assert.equal(r.body.photo, old, 'sem foto nova mantém a atual');
  r = await pc.put('/api/me/posts/' + id, { texto: 'Texto novo', quitarFoto: true }); assert.equal(r.body.photo, '');
  assert.equal((await fetch(T.base + old)).status, 404, 'a foto antiga foi apagada');
  assert.equal((await pc.put('/api/me/posts/' + id, { texto: '', quitarFoto: true })).status, 422, 'não deixa a publicação vazia');
  assert.equal((await fan.put('/api/me/posts/' + id, { texto: 'invasão' })).status, 404, 'só a dona edita');
  r = await pc.put('/api/me/posts/' + id, { texto: 'De novo', foto: PNG.toString('base64') }); assert.equal(r.status, 200); assert.ok(r.body.photo);
});
test('publicação: foto inválida em base64 é recusada e não deixa publicação nem arquivo', async () => {
  const pc = PA;
  const r = await pc.post('/api/me/posts', { texto: 'ruim', foto: Buffer.from('isto não é imagem').toString('base64'), k: 'bad' });
  assert.equal(r.status, 415);
  assert.equal((await pc.get('/api/me/posts')).body.items.filter(p => p.texto === 'ruim').length, 0);
});

/* ---------- serviços ---------- */
let SA;
test('serviços: adicionar, editar, remover um a um, com validação', async () => {
  const pc = SA = await proSetup('svc1@x.com', CPF[4]);
  let r = await pc.get('/api/me/services'); assert.equal(r.status, 200); assert.equal(r.body.items.length, 1);
  r = await pc.post('/api/me/services', { n: 'Manutenção', p: '95,50', d: 60 }); assert.equal(r.status, 200); assert.equal(r.body.items.length, 2);
  const mid = r.body.items.find(s => s.n === 'Manutenção'); assert.equal(mid.p, 95.5);
  assert.equal((await pc.post('/api/me/services', { n: 'manutenção', p: 10, d: 60 })).status, 422, 'nome repetido (sem diferenciar acento/maiúscula)');
  assert.equal((await pc.post('/api/me/services', { n: 'A', p: 10, d: 60 })).status, 422);
  assert.equal((await pc.post('/api/me/services', { n: 'Valido', p: 0, d: 60 })).status, 422);
  assert.equal((await pc.post('/api/me/services', { n: 'Valido', p: 10, d: 61 })).status, 422);
  r = await pc.put('/api/me/services/' + mid.id, { n: 'Manutenção completa', p: 100, d: 90 }); assert.equal(r.status, 200);
  assert.ok(r.body.items.some(s => s.id === mid.id && s.n === 'Manutenção completa' && s.p === 100 && s.d === 90));
  assert.equal((await pc.put('/api/me/services/999999', { n: 'Nada', p: 10, d: 60 })).status, 404);
  assert.equal((await pc.del('/api/me/services/' + mid.id)).status, 200);
  const last = (await pc.get('/api/me/services')).body.items[0];
  assert.equal((await pc.del('/api/me/services/' + last.id)).status, 409, 'o perfil precisa manter ao menos um serviço');
  assert.ok((await pc.get('/api/me/setup')).body.services.every(s => s.id), 'o perfil devolve os ids dos serviços');
});
test('serviços: cliente comum e perfil sem cadastro concluído não gerenciam serviços; um perfil não mexe nos serviços do outro', async () => {
  const cli = T.client(); await signup(cli, { doc: '52998224725', email: 'cli@x.com' });
  assert.equal((await cli.post('/api/me/services', { n: 'Teste', p: 10, d: 60 })).status, 403);
  const a = SA, b = await proSetup('svc3@x.com', '12345678909');
  const idA = (await a.get('/api/me/services')).body.items[0].id;
  assert.equal((await b.put('/api/me/services/' + idA, { n: 'Invasão', p: 10, d: 60 })).status, 404);
  assert.equal((await b.del('/api/me/services/' + idA)).status, 404);
  assert.ok((await a.get('/api/me/services')).body.items.some(x => x.id === idA && x.n === 'Fio a fio'));
});
