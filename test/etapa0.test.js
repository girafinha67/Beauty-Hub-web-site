'use strict';
/* helpers primeiro: ele define um DATA_DIR temporário ANTES de a configuração ser lida (senão os testes gravariam em data/ do projeto). */
require('./helpers');
const http = require('node:http');
const crypto = require('node:crypto');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const F = require('./fixtures');
let mp;
before(async () => {
  mp = http.createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ status: 'pending' })); });
  await new Promise(r => mp.listen(0, r));
  process.env.MP_ACCESS_TOKEN = 'TESTE'; process.env.MP_API_BASE = 'http://127.0.0.1:' + mp.address().port;
});
after(() => mp.close());
const signup = (c, o) => c.post('/api/auth/signup', { nome: 'Maria Silva', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'encontrar', papel: 'Cliente', ...o });

test('imagens: remove EXIF/GPS, texto do PNG e EXIF do WebP; JPEG mantém só a orientação', () => {
  const { sanitize } = require('../lib/images');
  const j = sanitize(F.JPG_EXIF);
  assert.equal(j.ext, 'jpg');
  for (const s of ['MARCA-SEGREDO-CAMERA', 'COMENTARIO-SEGREDO']) assert.ok(!j.buf.includes(s), s);
  const i = j.buf.indexOf('Exif\0\0', 0, 'latin1'); // sobrou um EXIF mínimo, só com a orientação (6)
  assert.ok(i > 0); assert.equal(j.buf.readUInt16BE(i - 2), 34); assert.equal(j.buf.readUInt16BE(i + 24), 6);
  assert.equal(j.buf.indexOf('Exif', i + 6, 'latin1'), -1, 'só um bloco EXIF');
  assert.deepEqual(sanitize(j.buf).buf, j.buf, 'limpar de novo não muda nada');
  const p = sanitize(F.PNG_TEXT); assert.equal(p.ext, 'png'); assert.ok(!p.buf.includes('SEGREDO-AUTOR'));
  const w = sanitize(F.WEBP_EXIF); assert.equal(w.ext, 'webp'); assert.ok(!w.buf.includes('MARCA-SEGREDO-WEBP'));
  assert.equal(w.buf.readUInt32LE(4) + 8, w.buf.length, 'tamanho RIFF coerente');
});

test('imagens: rejeita arquivo corrompido ou que não é imagem', () => {
  const { sanitize } = require('../lib/images');
  assert.equal(sanitize(F.JPG_EXIF.subarray(0, 40)).error, 'invalid');
  assert.equal(sanitize(Buffer.concat([F.PNG_CLEAN.subarray(0, 8), Buffer.alloc(64)])).error, 'invalid');
  assert.equal(sanitize(F.PNG_CLEAN.subarray(0, F.PNG_CLEAN.length - 6)).error, 'invalid');
  assert.equal(sanitize(Buffer.from('<svg onload=alert(1)></svg>')).error, 'format');
});

test('upload de ponta a ponta: o arquivo servido não tem metadados', async () => {
  const { boot, CPF } = require('./helpers'); const T = await boot(); const c = T.client();
  try {
    await signup(c, { nome: 'Helena Duarte', doc: CPF[0], email: 'h@x.com', obj: 'divulgar', papel: '' });
    const r = await c.raw('/api/me/photo', F.JPG_EXIF); assert.equal(r.status, 200);
    const img = await fetch(T.base + r.body.photo); const b = Buffer.from(await img.arrayBuffer());
    assert.match(img.headers.get('content-type'), /^image\/(jpeg|webp)$/); assert.ok(!b.includes('MARCA-SEGREDO-CAMERA'));
    assert.equal((await c.raw('/api/me/photo', F.JPG_EXIF.subarray(0, 50))).status, 415);
  } finally { T.server.close(); }
});

test('paginação de profissionais e anúncios; consulta de perfil e cache de consultas com teto', async () => {
  const { boot } = require('./helpers'); const T = await boot(), D = require('../lib/domain'), cli = T.client();
  try {
    const now = new Date().toISOString();
    const ids = [];
    for (let i = 1; i <= 5; i++) {
      const id = Number((await T.db.run('INSERT INTO accounts(nome,tel,doc,email,obj,papel,pw,created_at) VALUES(?,?,?,?,?,?,?,?)', 'Pro ' + i + ' Silva', '41999998888', '52998224725', `p${i}@x.com`, 'divulgar', '', 'x', now)).lastInsertRowid); ids.push(id);
      await T.db.run(`INSERT INTO setups(account_id,done,rua,num,cidade,uf,nome_prof,spec,atend,dias,abre,fecha,pagto,wa) VALUES(?,1,'Rua','1','Curitiba','PR',?,'Lash','estudio','[2,3,4]','09:00','18:00','["Pix"]','41999998888')`, id, 'Pro ' + i);
      await T.db.run('INSERT INTO services(account_id,nome,preco,duracao,pos) VALUES(?,?,?,?,0)', id, 'Volume', 100 + i, 60);
    }
    let r = (await cli.get('/api/pros?limit=2&offset=1')).body;
    assert.equal(r.items.length, 2); assert.equal(r.total, 5); assert.equal(r.offset, 1);
    assert.equal((await cli.get('/api/pros')).body.items.length, 5, 'sem parâmetros: comportamento igual ao anterior');
    const p = (await cli.get('/api/pros/p' + ids[2])).body; assert.equal(p.name, 'Pro 3'); assert.equal(p.services[0].p, 103);
    assert.equal((await cli.get('/api/pros/p999')).status, 404);
    for (let i = 0; i < 700; i++) await D.loadPros({ id: ids[i % 5] }); // 700 perfis consultados: o cache de consultas não cresce
    assert.ok(T.db.stmtCacheSize() < 400, 'cache de consultas preparadas limitado');
    assert.equal((await cli.get('/api/listings?mod=eventos&limit=1&offset=0')).body.total, 0);
  } finally { T.server.close(); }
});

test('segurança: limite de login não permite travar a conta de outra pessoa; IP vem do cabeçalho confiável', async () => {
  const { boot, CPF } = require('./helpers'); const T = await boot(), cfg = require('../lib/config'); const v = T.client();
  await signup(v, { doc: CPF[2], email: 'vitima@x.com' });
  cfg.trustProxy = true;
  const login = (ip, email, senha, xff) => fetch(T.base + '/api/auth/login', { method: 'POST', headers: { 'X-BH': '1', 'Content-Type': 'application/json', 'True-Client-IP': ip, ...(xff ? { 'X-Forwarded-For': xff } : {}) }, body: JSON.stringify({ email, senha }) });
  try {
    for (let i = 0; i < 10; i++) assert.equal((await login('1.1.1.1', 'vitima@x.com', 'errada@1')).status, 401);
    assert.equal((await login('1.1.1.1', 'vitima@x.com', 'errada@1')).status, 429, 'o atacante é barrado (só as falhas contam)');
    assert.equal((await login('2.2.2.2', 'vitima@x.com', 'Senha@123')).status, 200, 'a dona da conta entra normalmente');
    let blocked = false; // girar o X-Forwarded-For não escapa do limite por IP
    for (let i = 0; i < 80 && !blocked; i++) blocked = (await login('3.3.3.3', `x${i}@x.com`, 'errada@1', `9.9.${i}.${i}`)).status === 429;
    assert.ok(blocked, 'limite por IP vale mesmo com X-Forwarded-For falso');
  } finally { cfg.trustProxy = false; T.server.close(); }
});

test('webhook do Mercado Pago: com segredo configurado exige assinatura válida', async () => {
  const { boot } = require('./helpers'); const T = await boot(), cfg = require('../lib/config'); cfg.mpToken = 'TESTE'; cfg.mpApi = 'http://127.0.0.1:' + mp.address().port;
  cfg.mpWebhookSecret = 'segredo-de-teste';
  const send = headers => fetch(T.base + '/api/webhooks/mercadopago?data.id=123456&type=payment', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ type: 'payment', data: { id: '123456' } }) });
  try {
    assert.equal((await send({})).status, 401);
    assert.equal((await send({ 'x-signature': 'ts=1,v1=' + '0'.repeat(64), 'x-request-id': 'r1' })).status, 401);
    const ts = String(Date.now()), sig = crypto.createHmac('sha256', 'segredo-de-teste').update(`id:123456;request-id:req-1;ts:${ts};`).digest('hex');
    assert.equal((await send({ 'x-signature': `ts=${ts},v1=${sig}`, 'x-request-id': 'req-1' })).status, 200);
    cfg.mpWebhookSecret = ''; // sem segredo: comportamento anterior (o pagamento é conferido na API do MP)
    assert.equal((await send({})).status, 200);
  } finally { cfg.mpWebhookSecret = ''; cfg.mpToken = ''; T.server.close(); }
});

test('cache: chat não zera o cache público; plano editado aparece na hora', async () => {
  const { boot, CPF } = require('./helpers'); const T = await boot(), cache = require('../lib/cache'); const a = T.client(), b = T.client(), adm = T.client();
  try {
    await signup(a, { doc: CPF[0], email: 'a1@x.com' }); const rb = await signup(b, { nome: 'Joana Lima', doc: CPF[1], email: 'b1@x.com' });
    await signup(adm, { nome: 'Admin Geral', doc: CPF[3], email: 'adm@x.com' }); await T.db.run(`UPDATE accounts SET role='admin' WHERE email='adm@x.com'`);
    const conv = (await a.post('/api/conversations', { to: rb.body.account.id })).body;
    const v0 = cache.ver; assert.equal((await a.post(`/api/conversations/${conv.id}/messages`, { body: 'oi' })).status, 200);
    assert.equal(cache.ver, v0, 'mensagem não invalida o cache de leitura');
    const r = await adm.put('/api/admin/plans/basico', { price: 59.9, perms: { proc: 5 } });
    assert.equal(r.body.plans.basico.price, 59.9, 'resposta já traz o preço novo');
    assert.equal((await a.get('/api/me')).body.plans.basico.price, 59.9);
  } finally { T.server.close(); }
});

test('observabilidade: métricas só para admin, /api/ready sinaliza reinício', async () => {
  const { boot, CPF } = require('./helpers'); const T = await boot(), m = require('../lib/metrics'); const u = T.client(), adm = T.client();
  try {
    await signup(u, { doc: CPF[0], email: 'u@x.com' }); await signup(adm, { nome: 'Admin Geral', doc: CPF[1], email: 'ad@x.com' });
    await T.db.run(`UPDATE accounts SET role='admin' WHERE email='ad@x.com'`);
    assert.equal((await u.get('/api/admin/metrics')).status, 403);
    const s = (await adm.get('/api/admin/metrics')).body;
    assert.ok(s.latencyMs.samples > 0 && 'p95' in s.latencyMs && 'p99' in s.latencyMs && s.memoryMB.rss > 0 && s.requests.total > 0);
    assert.ok(!JSON.stringify(s).includes('@x.com'), 'sem dados pessoais nas métricas');
    assert.ok(['sqlite', 'postgres'].includes(s.db.driver) && s.db.queries > 0 && 'slow' in s.db, 'estatísticas do banco');
    assert.ok(['local', 's3'].includes(s.storage.driver) && 'putFail' in s.storage, 'estatísticas de armazenamento');
    if (s.db.driver === 'postgres') assert.ok(s.db.pool.max >= 2 && 'waiting' in s.db.pool, 'conexões do pool');
    assert.equal((await u.get('/api/ready')).status, 200);
    m.state.draining = true; assert.equal((await u.get('/api/ready')).status, 503); assert.equal((await u.get('/api/health')).status, 200);
  } finally { m.state.draining = false; T.server.close(); }
});

test('cache de respostas públicas: só anônimo, invalida após escrita, logado não usa', async () => {
  const { boot, CPF } = require('./helpers'); const T = await boot(), cache = require('../lib/cache'); const anon = T.client(), u = T.client();
  try {
    const now = new Date().toISOString();
    const id = Number((await T.db.run('INSERT INTO accounts(nome,tel,doc,email,obj,papel,pw,created_at) VALUES(?,?,?,?,?,?,?,?)', 'Cache Pro', '41999998888', '52998224725', 'cp@x.com', 'divulgar', '', 'x', now)).lastInsertRowid);
    await T.db.run(`INSERT INTO setups(account_id,done,rua,num,cidade,uf,nome_prof,spec,atend,dias,abre,fecha,pagto,wa) VALUES(?,1,'Rua','1','Curitiba','PR','Cache Pro','Lash','estudio','[2,3]','09:00','18:00','["Pix"]','41999998888')`, id);
    await T.db.run('INSERT INTO services(account_id,nome,preco,duracao,pos) VALUES(?,?,?,?,0)', id, 'Volume', 100, 60);
    const get = () => fetch(T.base + '/api/pros', { headers: { 'X-BH': '1' } });
    const a = await get(); assert.equal(a.headers.get('x-cache'), null); const ja = await a.json();
    const b = await get(); assert.equal(b.headers.get('x-cache'), 'HIT'); assert.deepEqual(await b.json(), ja);
    await T.db.run(`UPDATE setups SET nome_prof='Nome Novo' WHERE account_id=?`, id);
    const nameOf = j => j.items.find(x => x.acc === id).name;
    assert.equal(nameOf(await (await get()).json()), 'Cache Pro', 'dentro do TTL e sem escrita: resposta em cache');
    cache.bump(); // uma escrita bem-sucedida faz isso
    const c = await get(); assert.equal(c.headers.get('x-cache'), null); assert.equal(nameOf(await c.json()), 'Nome Novo');
    await signup(u, { doc: CPF[0], email: 'cc@x.com' });
    assert.equal((await u.get('/api/pros')).status, 200); // logado não passa pelo cache (flags por usuário, ex.: own)
    const r = await fetch(T.base + '/api/pros', { headers: { 'X-BH': '1', Cookie: 'bh_sid=invalido' } }); assert.equal(r.status, 200);
  } finally { T.server.close(); }
});
