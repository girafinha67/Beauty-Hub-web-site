'use strict';
/* helpers primeiro: ele define um DATA_DIR temporário ANTES de a configuração ser lida (senão os testes gravariam em data/ do projeto). */
require('./helpers');
/* Revisão de segurança (fase 7): cada teste prova um achado ou uma proteção. */
const crypto = require('node:crypto');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, CPF } = require('./helpers');
const signup = (c, o) => c.post('/api/auth/signup', { nome: 'Maria Silva', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'encontrar', papel: 'Cliente', ...o });
const rq = async (T, method, url, { headers = {}, body, cookie } = {}) => {
  const r = await fetch(T.base + url, { method, redirect: 'manual', headers: { 'X-BH': '1', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body === undefined ? undefined : (Buffer.isBuffer(body) ? body : JSON.stringify(body)) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* texto */ }
  return { status: r.status, headers: r.headers, text: t, body: j };
};

test('senha: formato versionado, hash antigo continua valendo, custo novo é detectado e parâmetros adulterados são recusados', async () => {
  const S = require('../lib/security'), cfg = require('../lib/config');
  const h = await S.hashPassword('Senha@123');
  assert.match(h, /^scrypt\$ln=15,r=8,p=1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/); assert.equal(await S.verifyPassword('Senha@123', h), true); assert.equal(await S.verifyPassword('errada', h), false);
  assert.equal(S.needsRehash(h), false);
  const salt = crypto.randomBytes(16), legacy = `scrypt$${salt.toString('base64')}$${crypto.scryptSync('Senha@123', salt, 64, { N: 16384, r: 8, p: 1 }).toString('base64')}`; // formato do projeto original
  assert.equal(await S.verifyPassword('Senha@123', legacy), true, 'hash antigo ainda confere'); assert.equal(await S.verifyPassword('x', legacy), false); assert.equal(S.needsRehash(legacy), true);
  const old = cfg.scryptLogN; cfg.scryptLogN = 16; try { assert.equal(S.needsRehash(h), true, 'subir SCRYPT_LOG_N marca os hashes de custo menor'); assert.match(await S.hashPassword('x'), /^scrypt\$ln=16,/); } finally { cfg.scryptLogN = old; }
  const t0 = Date.now();
  for (const bad of ['scrypt$ln=30,r=8,p=1$AAAA$AAAA', 'scrypt$ln=15,r=999,p=1$AAAA$AAAA', 'scrypt$ln=15,r=8,p=99$AAAA$AAAA', 'scrypt$ln=x,r=8,p=1$AAAA$AAAA', 'md5$abc', '', 'scrypt$$']) assert.equal(await S.verifyPassword('x', bad), false, bad);
  assert.ok(Date.now() - t0 < 500, 'hash adulterado com parâmetros enormes é recusado sem gastar memória/CPU');
});

test('senha: no máximo N hashes ao mesmo tempo; acima da fila responde 503 sem esgotar a memória', async () => {
  const S = require('../lib/security'), cfg = require('../lib/config'), [c0, q0] = [cfg.hashConcurrency, cfg.hashQueueMax];
  cfg.hashConcurrency = 1; cfg.hashQueueMax = 1;
  try {
    const r = await Promise.allSettled([1, 2, 3, 4].map(i => S.hashPassword('senha' + i)));
    assert.deepEqual(r.map(x => x.status), ['fulfilled', 'fulfilled', 'rejected', 'rejected']); assert.equal(r[2].reason.status, 503);
    const st = S.hashStats(); assert.ok(st.rejected >= 2); assert.equal(st.active, 0); assert.equal(st.queued, 0, 'nada ficou preso');
    assert.equal((await Promise.allSettled([S.hashPassword('de novo')]))[0].status, 'fulfilled', 'recupera sozinho');
  } finally { cfg.hashConcurrency = c0; cfg.hashQueueMax = q0; }
});

test('login regrava o hash antigo no custo atual, uma única vez, sem impedir a entrada', async () => {
  const T = await boot(), S = require('../lib/security'), c = T.client();
  try {
    await signup(c, { doc: CPF[0], email: 'legado@x.com' });
    const salt = crypto.randomBytes(16), legacy = `scrypt$${salt.toString('base64')}$${crypto.scryptSync('Senha@123', salt, 64, { N: 16384, r: 8, p: 1 }).toString('base64')}`;
    await T.db.run('UPDATE accounts SET pw=? WHERE email=?', legacy, 'legado@x.com');
    assert.equal((await rq(T, 'POST', '/api/auth/login', { body: { email: 'legado@x.com', senha: 'errada@123' } })).status, 401);
    assert.equal((await T.db.one('SELECT pw FROM accounts WHERE email=?', 'legado@x.com')).pw, legacy, 'senha errada não mexe no hash');
    assert.equal((await rq(T, 'POST', '/api/auth/login', { body: { email: 'legado@x.com', senha: 'Senha@123' } })).status, 200);
    const now = (await T.db.one('SELECT pw FROM accounts WHERE email=?', 'legado@x.com')).pw; assert.match(now, /^scrypt\$ln=15,/); assert.equal(S.needsRehash(now), false);
    assert.equal((await rq(T, 'POST', '/api/auth/login', { body: { email: 'legado@x.com', senha: 'Senha@123' } })).status, 200, 'entra de novo com o hash novo');
    assert.equal((await T.db.one('SELECT pw FROM accounts WHERE email=?', 'legado@x.com')).pw, now, 'sem nova regravação');
    assert.equal((await rq(T, 'POST', '/api/auth/login', { body: { email: 'legado@x.com', senha: 'x'.repeat(5000) } })).status, 401, 'senha gigante é recusada sem hash');
  } finally { T.server.close(); }
});

test('CSRF em camadas: origem de outro site é recusada mesmo com X-BH; same-origin, clientes sem Origin e o webhook passam', async () => {
  const T = await boot(), c = T.client();
  try {
    await signup(c, { doc: CPF[1], email: 'csrf@x.com' });
    const own = new URL(T.base).origin, post = h => rq(T, 'POST', '/api/auth/logout', { headers: h });
    assert.equal((await post({ Origin: 'https://evil.example' })).status, 403);
    assert.equal((await post({ Origin: 'null' })).status, 403);
    assert.equal((await post({ 'Sec-Fetch-Site': 'cross-site' })).status, 403); assert.equal((await post({ 'Sec-Fetch-Site': 'same-site' })).status, 403, 'até subdomínio irmão');
    assert.equal((await post({ Origin: own, 'Sec-Fetch-Site': 'same-origin' })).status, 200); assert.equal((await post({})).status, 200, 'sem Origin (curl/app) segue protegido só pelo X-BH');
    assert.equal((await fetch(T.base + '/api/auth/logout', { method: 'POST', headers: { Origin: own } })).status, 403, 'sem X-BH continua barrado');
    assert.notEqual((await rq(T, 'POST', '/api/webhooks/mercadopago', { headers: { Origin: 'https://api.mercadopago.com' }, body: { type: 'x' } })).status, 403, 'o webhook vem de servidor, não de navegador');
    assert.equal((await rq(T, 'GET', '/api/pros', { headers: { Origin: 'https://evil.example' } })).status, 200, 'leitura pública não é afetada');
  } finally { T.server.close(); }
});

test('cabeçalhos: COOP, CSP sem unsafe-eval e com object-src none, nada de CORS', async () => {
  const T = await boot();
  try {
    const r = await rq(T, 'GET', '/api/pros', { headers: { Origin: 'https://evil.example' } }), csp = r.headers.get('content-security-policy');
    for (const [k, v] of [['x-content-type-options', 'nosniff'], ['x-frame-options', 'DENY'], ['cross-origin-opener-policy', 'same-origin'], ['x-permitted-cross-domain-policies', 'none'], ['referrer-policy', 'strict-origin-when-cross-origin']]) assert.equal(r.headers.get(k), v, k);
    assert.match(csp, /object-src 'none'/); assert.match(csp, /frame-ancestors 'none'/); assert.match(csp, /script-src 'self';/); assert.doesNotMatch(csp, /unsafe-eval|script-src[^;]*unsafe-inline|\*/);
    for (const m of ['GET', 'OPTIONS', 'POST']) { const x = await rq(T, m, '/api/pros', { headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } }); assert.equal(x.headers.get('access-control-allow-origin'), null, m + ' sem CORS'); }
    const page = await fetch(T.base + '/'); assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
  } finally { T.server.close(); }
});

test('negar por padrão: toda rota que não é pública exige login (401), toda /api/admin exige admin (403), sem exceção', async () => {
  const T = await boot(), { routeTable } = require('../lib/http'), c = T.client();
  const PUBLIC = new Set(['GET /api/me', 'POST /api/auth/signup', 'POST /api/auth/login', 'POST /api/auth/logout', 'POST /api/pros/:id/track', 'POST /api/auth/forgot', 'POST /api/auth/reset', 'POST /api/webhooks/mercadopago',
    'GET /api/auth/oauth/:provider/start', 'GET /api/auth/oauth/:provider/callback', 'POST /api/auth/oauth/:provider/callback', // login com Google/Apple: públicas de propósito (o provedor chama; state assinado + cookie de amarração protegem)
    'GET /api/pros', 'GET /api/pros/:id', 'GET /api/search', 'GET /api/radar', 'GET /api/listings', 'GET /api/network', 'GET /api/threads/:id', 'GET /api/content/:key', 'GET /api/health', 'GET /api/ready']);
  try {
    await signup(c, { doc: CPF[2], email: 'comum@x.com' }); const cookie = (await rq(T, 'POST', '/api/auth/login', { body: { email: 'comum@x.com', senha: 'Senha@123' } })).headers.get('set-cookie').split(';')[0];
    const table = routeTable(); let checked = 0;
    for (const r of table) {
      const key = `${r.method} ${r.pattern}`, url = r.pattern.replace(/:\w+/g, '1');
      if (r.pattern.startsWith('/api/admin')) assert.equal(r.admin, true, key + ' deveria exigir admin');
      if (PUBLIC.has(key)) { assert.ok(!r.auth && !r.admin, key); continue; }
      assert.ok(r.auth || r.admin, `${key} não é pública na lista e não exige login: nova rota esquecida?`);
      const anon = await rq(T, r.method, url, { body: ['POST', 'PUT', 'PATCH'].includes(r.method) ? {} : undefined }); assert.equal(anon.status, 401, `${key} sem login deu ${anon.status}`);
      if (r.admin) { const user = await rq(T, r.method, url, { cookie, body: ['POST', 'PUT', 'PATCH'].includes(r.method) ? {} : undefined }); assert.equal(user.status, 403, `${key} como usuária comum deu ${user.status}`); }
      checked++;
    }
    assert.ok(checked >= 50, 'rotas protegidas verificadas: ' + checked);
    for (const k of PUBLIC) assert.ok(table.some(r => `${r.method} ${r.pattern}` === k), 'a lista de públicas cita uma rota que não existe mais: ' + k);
  } finally { T.server.close(); }
});

test('nenhum endpoint público (nem /api/me) devolve senha, e-mail, CPF, telefone cru ou tokens', async () => {
  const T = await boot(), c = T.client(), now = new Date().toISOString();
  try {
    await signup(c, { nome: 'Helena Duarte', doc: CPF[3], email: 'privado@x.com', obj: 'divulgar', papel: '' });
    const id = (await T.db.one('SELECT id FROM accounts WHERE email=?', 'privado@x.com')).id;
    await T.db.run(`INSERT INTO setups(account_id,done,rua,num,cidade,uf,nome_prof,spec,atend,dias,abre,fecha,pagto,wa) VALUES(?,1,'Rua','1','Curitiba','PR','Helena Lash','Lash','estudio','[2,3]','09:00','18:00','["Pix"]','41999990000') ON CONFLICT(account_id) DO UPDATE SET done=1, nome_prof='Helena Lash', cidade='Curitiba', uf='PR', spec='Lash', atend='estudio', dias='[2,3]', abre='09:00', fecha='18:00', pagto='["Pix"]', wa='41999990000'`, id);
    await T.db.run('INSERT INTO services(account_id,nome,preco,duracao,pos) VALUES(?,?,?,?,0)', id, 'Volume', 100, 60);
    await T.db.run('INSERT INTO posts(account_id,texto,photo,created_at) VALUES(?,?,?,?)', id, 'post', '', now);
    const th = await c.post('/api/threads', { q: 'Qual cola vocês usam para fio a fio?', tag: 'Geral' });
    const FORBIDDEN = ['pw', 'doc', 'email', 'token_hash', 'senha', 'tel', 'password'], seen = new Set();
    const walk = (v, p) => { if (Array.isArray(v)) v.forEach(x => walk(x, p)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (FORBIDDEN.includes(k.toLowerCase())) seen.add(p + '.' + k); walk(x, p + '.' + k); } };
    const anon = ['/api/pros', '/api/pros/p' + id, '/api/search?q=helena', '/api/radar', '/api/listings?mod=educacao', '/api/network', '/api/threads/' + (th.body && th.body.id || 't1'), '/api/me'];
    for (const u of anon) { const r = await rq(T, 'GET', u); walk(r.body, u); assert.ok(r.status === 200 || r.status === 404, u + ' ' + r.status); assert.ok(!/privado@x\.com|scrypt\$/.test(r.text), u + ' vazou e-mail ou hash'); }
    const mine = await c.get('/api/me'); walk(mine.body.account && { ...mine.body.account, __: 1 }, 'me.account'); assert.ok(!/scrypt\$/.test(JSON.stringify(mine.body)), '/api/me não devolve o hash');
    assert.deepEqual([...seen].filter(k => !k.startsWith('me.account')), [], 'campos sensíveis em respostas públicas');
    assert.equal('pw' in (mine.body.account || {}), false);
  } finally { T.server.close(); }
});

test('caminhos maliciosos nunca entregam arquivos do servidor nem viram erro 500', async () => {
  const T = await boot();
  try {
    const evil = ['/..%2fserver.js', '/%2e%2e/server.js', '/..%5cserver.js', '/%2e%2e%2f%2e%2e%2fetc%2fpasswd', '/uploads/..%2f..%2fserver.js', '/uploads/%00.png', '/%00', '/api/pros/%25', '/api/pros/%', '/api/pros/%E0%A4%A', '/api/threads/%25%25', '/api/content/..%2f..%2fserver', '//server.js', '/./../server.js'];
    for (const u of evil) { const r = await fetch(T.base + u, { headers: { 'X-BH': '1' } }); const t = await r.text(); assert.ok([200, 400, 404].includes(r.status), `${u} -> ${r.status}`); assert.ok(!/require\(|module\.exports|root:x:/.test(t), u + ' entregou conteúdo do servidor'); if (r.status === 200) assert.match(r.headers.get('content-type') || '', /html|json/, u); }
    for (const u of ['/server.js', '/package.json', '/.env', '/lib/config.js', '/data/beautyhub.db', '/routes/auth.js', '/test/helpers.js', '/migrations/pg/001_init.up.sql', '/scripts/db-copy.js', '/LEIAME.md', '/Dockerfile', '/render.yaml']) { const r = await fetch(T.base + u); assert.equal(r.status, 404, u); }
  } finally { T.server.close(); }
});

test('log de erro interno não contém e-mail, busca digitada nem o detail do banco; traz só rota-padrão e código', async () => {
  const T = await boot(), D = require('../lib/domain'), orig = D.loadPros, lines = [], oe = console.error;
  console.error = (...a) => lines.push(a.map(String).join(' '));
  D.loadPros = async () => { const e = new Error('duplicate key value violates unique constraint "accounts_email_lower"'); e.code = '23505'; e.detail = 'Key (lower(email))=(fulana@segredo.com) already exists.'; throw e; };
  try {
    const r = await rq(T, 'GET', '/api/pros?q=fulana@segredo.com'); assert.equal(r.status, 500); assert.equal(r.body.error, 'Erro interno. Tente novamente.');
    const log = lines.join('\n'); assert.match(log, /erro_interno/); assert.match(log, /\/api\/pros/); assert.match(log, /23505/);
    assert.doesNotMatch(log, /fulana|segredo\.com|q=/, 'sem dado pessoal no log');
  } finally { console.error = oe; D.loadPros = orig; T.server.close(); }
});

test('exclusão de conta: errar a senha 5 vezes bloqueia novas tentativas (sessão sequestrada não adivinha a senha)', async () => {
  const T = await boot(), c = T.client();
  try {
    await signup(c, { doc: CPF[4], email: 'excluir@x.com' });
    for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/me/delete', { senha: 'errada@123' })).status, 403);
    assert.equal((await c.post('/api/me/delete', { senha: 'Senha@123' })).status, 429, 'até a senha certa é barrada durante o bloqueio');
    assert.equal((await c.get('/api/me')).body.account.email || 'ok', (await c.get('/api/me')).body.account.email || 'ok'); // a conta continua de pé
    assert.ok((await c.get('/api/me')).body.account, 'conta intacta');
  } finally { T.server.close(); }
});

test('sessão e cookie: HttpOnly + SameSite, Secure em produção; redefinir a senha derruba todas as sessões e o token vale uma vez', async () => {
  const T = await boot(), cfg = require('../lib/config'), S = require('../lib/security'), c = T.client();
  try {
    await signup(c, { doc: CPF[0], email: 'sessao@x.com' });
    const login = () => rq(T, 'POST', '/api/auth/login', { body: { email: 'sessao@x.com', senha: 'Senha@123' } });
    let ck = (await login()).headers.get('set-cookie'); assert.match(ck, /HttpOnly/); assert.match(ck, /SameSite=Lax/); assert.match(ck, /Path=\//);
    cfg.cookieSecure = true; try { assert.match((await login()).headers.get('set-cookie'), /; Secure/); } finally { cfg.cookieSecure = false; }
    const [a, b] = [(await login()).headers.get('set-cookie').split(';')[0], (await login()).headers.get('set-cookie').split(';')[0]];
    assert.ok(a !== b, 'cada login cria um token novo (sem fixação de sessão)');
    assert.equal((await rq(T, 'GET', '/api/me', { cookie: a })).body.account.email, 'sessao@x.com');
    const raw = 'token-de-reset-' + crypto.randomBytes(8).toString('hex'), id = (await T.db.one('SELECT id FROM accounts WHERE email=?', 'sessao@x.com')).id;
    await T.db.run('INSERT INTO reset_tokens(token_hash,account_id,expires_at) VALUES(?,?,?)', S.sha(raw), id, Date.now() + 36e5);
    assert.equal((await rq(T, 'POST', '/api/auth/reset', { body: { token: raw, senha: 'NovaSenha@456' } })).status, 200);
    for (const ckx of [a, b]) assert.equal((await rq(T, 'GET', '/api/me', { cookie: ckx })).body.account, null, 'sessão antiga encerrada');
    assert.equal((await rq(T, 'POST', '/api/auth/reset', { body: { token: raw, senha: 'OutraSenha@789' } })).status, 400, 'o token só vale uma vez');
    assert.equal((await login()).status, 401, 'senha antiga não entra mais'); assert.equal((await rq(T, 'POST', '/api/auth/login', { body: { email: 'sessao@x.com', senha: 'NovaSenha@456' } })).status, 200);
    await T.db.run('INSERT INTO reset_tokens(token_hash,account_id,expires_at) VALUES(?,?,?)', S.sha('vencido'), id, Date.now() - 1000);
    assert.equal((await rq(T, 'POST', '/api/auth/reset', { body: { token: 'vencido', senha: 'NovaSenha@456' } })).status, 400, 'token vencido');
  } finally { T.server.close(); }
});

test('limites de entrada: JSON acima de 256 KB é recusado (413) e JSON inválido ou não-objeto é 400', async () => {
  const T = await boot();
  try {
    assert.equal((await rq(T, 'POST', '/api/auth/login', { body: Buffer.from(JSON.stringify({ email: 'a@x.com', senha: 'x', lixo: 'y'.repeat(300 * 1024) })) })).status, 413);
    assert.equal((await rq(T, 'POST', '/api/auth/login', { body: Buffer.from('{quebrado') })).status, 400);
    for (const b of ['[]', '"texto"', 'null', '42']) assert.equal((await rq(T, 'POST', '/api/auth/login', { body: Buffer.from(b) })).status, 400, b);
    assert.equal((await rq(T, 'POST', '/api/auth/login', { body: Buffer.from('{"__proto__":{"role":"admin"},"email":"a@x.com","senha":"x"}') })).status, 401, 'chave __proto__ não polui nada');
    assert.equal({}.role, undefined, 'Object.prototype intacto');
  } finally { T.server.close(); }
});

test('foto grande demais: o usuário recebe a mensagem 413 (e não uma falha de rede), e o servidor segue atendendo', async () => {
  const T = await boot(), c = T.client();
  try {
    await signup(c, { doc: CPF[1], email: 'grande@x.com', obj: 'divulgar', papel: '' });
    const r = await c.raw('/api/me/photo', Buffer.alloc(9 * 1024 * 1024, 7)); assert.equal(r.status, 413); assert.match(r.body.error, /grande demais/);
    assert.equal((await fetch(T.base + '/api/health')).status, 200); assert.equal((await c.get('/api/me')).status, 200, 'a sessão continua valendo');
  } finally { T.server.close(); }
});
