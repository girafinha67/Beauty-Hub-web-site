'use strict';
/* Login com Google e Apple contra um provedor de mentira (só neste teste): ele assina id_tokens de verdade (RS256),
   publica as chaves (JWKS) e confere o segredo do cliente (no Apple, um JWT ES256 assinado com a chave .p8). */
require('./helpers');
const http = require('node:http');
const crypto = require('node:crypto');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const b64u = v => Buffer.from(v).toString('base64url');
const GID = 'google-client.apps.test', APID = 'br.com.hasbeauty.web', TEAM = 'TEAM123456', KID = 'KEY1234567';
let idp, T, base, cfg, rsa, other, appleEc, appleSecretOk = 0;
const CODES = new Map();   // code -> { provider, claims, nonce, ... }

function idToken(claims, key = rsa.privateKey, kid = 'k1') {
  const h = b64u(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })), b = b64u(JSON.stringify(claims));
  return h + '.' + b + '.' + b64u(crypto.sign('RSA-SHA256', Buffer.from(h + '.' + b), key));
}
before(async () => {
  rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  appleEc = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  idp = http.createServer((req, res) => {
    let b = ''; req.on('data', c => b += c); req.on('end', () => {
      if (req.url === '/jwks') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ keys: [{ ...rsa.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] })); }
      if (req.url === '/token' && req.method === 'POST') {
        const f = Object.fromEntries(new URLSearchParams(b)), c = CODES.get(f.code);
        res.setHeader('Content-Type', 'application/json');
        const bad = (why) => { res.statusCode = 400; res.end(JSON.stringify({ error: why })); };
        if (!c || c.used) return bad('invalid_grant');
        c.used = true;
        if (f.redirect_uri !== `${cfg.baseUrl}/api/auth/oauth/${c.provider}/callback`) return bad('redirect_mismatch');
        if (c.provider === 'google') { if (f.client_id !== GID || f.client_secret !== 'segredo-google') return bad('invalid_client'); }
        else {
          if (f.client_id !== APID) return bad('invalid_client');
          const [h, p, s] = f.client_secret.split('.'), pl = JSON.parse(Buffer.from(p, 'base64url'));
          const ok = crypto.verify('sha256', Buffer.from(h + '.' + p), { key: appleEc.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
          if (!ok || pl.iss !== TEAM || pl.sub !== APID || pl.aud !== 'https://appleid.apple.com' || JSON.parse(Buffer.from(h, 'base64url')).kid !== KID) return bad('invalid_client');
          appleSecretOk++;
        }
        const now = Math.floor(Date.now() / 1000);
        const claims = { iss: c.provider === 'google' ? 'https://accounts.google.com' : 'https://appleid.apple.com', aud: c.provider === 'google' ? GID : APID, iat: now, exp: now + 600, nonce: c.nonce, ...c.claims, ...c.override };
        return res.end(JSON.stringify({ access_token: 'x', id_token: idToken(claims, c.signWith || rsa.privateKey) }));
      }
      res.statusCode = 404; res.end();
    });
  });
  await new Promise(r => idp.listen(0, r));
  const o = 'http://127.0.0.1:' + idp.address().port;
  Object.assign(process.env, {
    GOOGLE_CLIENT_ID: GID, GOOGLE_CLIENT_SECRET: 'segredo-google', GOOGLE_AUTH_URL: o + '/authorize', GOOGLE_TOKEN_URL: o + '/token', GOOGLE_JWKS_URL: o + '/jwks',
    APPLE_CLIENT_ID: APID, APPLE_TEAM_ID: TEAM, APPLE_KEY_ID: KID, APPLE_PRIVATE_KEY: appleEc.privateKey.export({ type: 'pkcs8', format: 'pem' }),
    APPLE_AUTH_URL: o + '/authorize', APPLE_TOKEN_URL: o + '/token', APPLE_JWKS_URL: o + '/jwks', OAUTH_STATE_SECRET: 'segredo-de-teste-bem-longo-0123456789'
  });
  T = await require('./helpers').boot(); base = T.base; cfg = require('../lib/config');
});
after(() => { T.server.close(); idp.close(); });

/* navegador mínimo: não segue redirecionamentos e guarda cookies */
async function nav(method, path, { cookie = '', form, headers = {} } = {}) {
  const r = await fetch(base + path, { method, redirect: 'manual', headers: { ...(cookie ? { Cookie: cookie } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...headers }, body: form ? new URLSearchParams(form).toString() : undefined });
  const jar = {}; for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
  return { status: r.status, location: r.headers.get('location'), jar, raw: r.headers.getSetCookie() };
}
/* passos 1 e 2: o site manda ao provedor; o provedor devolve um código. Retorna o necessário para chamar o callback. */
async function begin(provider, claims, override = {}, extra = {}) {
  const s = await nav('GET', `/api/auth/oauth/${provider}/start`);
  assert.equal(s.status, 302);
  const u = new URL(s.location), q = u.searchParams;
  const code = 'c' + crypto.randomBytes(6).toString('hex');
  CODES.set(code, { provider, claims, nonce: q.get('nonce'), override, ...extra });
  return { s, q, code, state: q.get('state'), cookie: 'bh_oa=' + s.jar.bh_oa, url: u };
}
const me = async sid => (await (await fetch(base + '/api/me', { headers: { Cookie: 'bh_sid=' + sid } })).json());
const G = (sub, email, name = 'Ana Souza') => ({ sub, email, email_verified: true, name });

test('o servidor informa quais provedores estão ligados', async () => {
  const j = await (await fetch(base + '/api/me')).json();
  assert.deepEqual(j.cfg.social, { google: true, apple: true });
});

test('start: manda ao provedor com state assinado, nonce e cookie de amarração', async () => {
  const g = await begin('google', G('g0', 'x@x.com'));
  assert.equal(g.url.pathname, '/authorize');
  assert.equal(g.q.get('client_id'), GID);
  assert.equal(g.q.get('response_type'), 'code');
  assert.equal(g.q.get('redirect_uri'), `${cfg.baseUrl}/api/auth/oauth/google/callback`);
  assert.match(g.q.get('scope'), /openid/);
  assert.ok(g.state.includes('.') && g.q.get('nonce').length === 64);
  assert.ok(g.s.raw.some(c => /^bh_oa=/.test(c) && /HttpOnly/.test(c)));
  const a = await begin('apple', G('a0', 'x@x.com'));
  assert.equal(a.q.get('response_mode'), 'form_post');
  assert.equal(a.q.get('scope'), 'name email');
  assert.equal((await nav('GET', '/api/auth/oauth/facebook/start')).status, 404);
});

let gSid, gId;
test('Google: cria a conta, entra, e pede o cadastro que falta (sem senha)', async () => {
  const x = await begin('google', G('g-ana', 'ana.social@x.com'));
  const cb = await nav('GET', `/api/auth/oauth/google/callback?code=${x.code}&state=${encodeURIComponent(x.state)}`, { cookie: x.cookie });
  assert.equal(cb.status, 302); assert.equal(cb.location, '/#home');
  assert.ok(cb.jar.bh_sid, 'sessão criada');
  gSid = cb.jar.bh_sid;
  const m = await me(gSid);
  assert.equal(m.account.email, 'ana.social@x.com'); assert.equal(m.account.nome, 'Ana Souza');
  assert.equal(m.account.needsProfile, true); assert.equal(m.account.hasPassword, false);
  gId = m.account.id;
  const idn = await T.db.one('SELECT * FROM identities WHERE provider=? AND sub=?', 'google', 'g-ana');
  assert.equal(idn.account_id, gId);
});

test('Google: entrar de novo com o mesmo sub volta à mesma conta (sem duplicar)', async () => {
  const x = await begin('google', G('g-ana', 'ana.social@x.com'));
  const cb = await nav('GET', `/api/auth/oauth/google/callback?code=${x.code}&state=${encodeURIComponent(x.state)}`, { cookie: x.cookie });
  assert.equal(cb.location, '/#home');
  assert.equal((await me(cb.jar.bh_sid)).account.id, gId);
  assert.equal((await T.db.one('SELECT COUNT(*) AS n FROM accounts WHERE lower(email)=?', 'ana.social@x.com')).n, 1);
});

test('completar cadastro: valida CPF/telefone/termos e só vale uma vez', async () => {
  const { CPF } = require('./helpers');
  const call = (b) => fetch(base + '/api/auth/complete', { method: 'POST', headers: { 'X-BH': '1', 'Content-Type': 'application/json', Cookie: 'bh_sid=' + gSid }, body: JSON.stringify(b) });
  let r = await call({ nome: 'Ana', tel: '1', doc: '111', aceite: false });
  assert.equal(r.status, 422); const f = (await r.json()).fields; assert.ok(f.nome && f.tel && f.doc && f.aceite);
  r = await call({ obj: 'encontrar', papel: 'Cliente', nome: 'Ana Souza Lima', tel: '41999998888', doc: CPF[2], aceite: true });
  assert.equal(r.status, 200);
  const m = await r.json(); assert.equal(m.account.needsProfile, false); assert.equal(m.account.nome, 'Ana Souza Lima');
  r = await call({ obj: 'encontrar', nome: 'Outra Pessoa', tel: '41999998888', doc: CPF[3], aceite: true });
  assert.equal(r.status, 409);
});

test('conta social não entra com senha (não há senha)', async () => {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'X-BH': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'ana.social@x.com', senha: '!' }) });
  assert.equal(r.status, 401);
});

test('e-mail que já tem conta com senha: não liga sozinho (padrão), liga com OAUTH_LINK_BY_EMAIL=1', async () => {
  const { CPF } = require('./helpers'), c = T.client();
  await c.post('/api/auth/signup', { nome: 'Bia Campos', tel: '41999998888', doc: CPF[0], email: 'bia@x.com', senha: 'Senha@123', aceite: true, obj: 'encontrar' });
  let x = await begin('google', G('g-bia', 'bia@x.com', 'Bia'));
  let cb = await nav('GET', `/api/auth/oauth/google/callback?code=${x.code}&state=${encodeURIComponent(x.state)}`, { cookie: x.cookie });
  assert.equal(cb.location, '/?oauth_error=emailexiste#entrar'); assert.ok(!cb.jar.bh_sid || cb.jar.bh_sid === '');
  assert.equal(await T.db.one('SELECT 1 FROM identities WHERE sub=?', 'g-bia'), undefined);
  cfg.oauthLinkByEmail = true;
  try {
    x = await begin('google', G('g-bia', 'bia@x.com', 'Bia'));
    cb = await nav('GET', `/api/auth/oauth/google/callback?code=${x.code}&state=${encodeURIComponent(x.state)}`, { cookie: x.cookie });
    assert.equal(cb.location, '/#home');
    const m = await me(cb.jar.bh_sid); assert.equal(m.account.email, 'bia@x.com'); assert.equal(m.account.hasPassword, true);
  } finally { cfg.oauthLinkByEmail = false; }
});

test('segurança: state adulterado, sem cookie, cookie de outro navegador, código repetido', async () => {
  const ok = async (x, cookie = x.cookie, state = x.state) => nav('GET', `/api/auth/oauth/google/callback?code=${x.code}&state=${encodeURIComponent(state)}`, { cookie });
  let x = await begin('google', G('g-s1', 's1@x.com'));
  assert.equal((await ok(x, x.cookie, x.state.slice(0, -2) + 'AA')).location, '/?oauth_error=sessao#entrar');
  x = await begin('google', G('g-s2', 's2@x.com'));
  assert.equal((await ok(x, '')).location, '/?oauth_error=sessao#entrar');                 // sem cookie (outro navegador)
  x = await begin('google', G('g-s3', 's3@x.com'));
  assert.equal((await ok(x, 'bh_oa=' + 'z'.repeat(24))).location, '/?oauth_error=sessao#entrar'); // cookie que não é deste login
  x = await begin('google', G('g-s4', 's4@x.com'));
  assert.equal((await ok(x)).location, '/#home');
  assert.equal((await ok(x)).location, '/?oauth_error=falhou#entrar');                     // o código só vale uma vez
  assert.equal(await T.db.one('SELECT 1 FROM identities WHERE sub IN (?,?,?)', 'g-s1', 'g-s2', 'g-s3'), undefined);
});

test('segurança: id_token com nonce, público, emissor ou assinatura errados é recusado', async () => {
  const cases = [
    ['nonce', { nonce: 'outro' }, {}], ['público', { aud: 'outro-app' }, {}], ['emissor', { iss: 'https://evil.test' }, {}],
    ['vencido', { exp: Math.floor(Date.now() / 1000) - 3600 }, {}], ['assinatura', {}, { signWith: other.privateKey }]
  ];
  for (const [nome, override, extra] of cases) {
    const x = await begin('google', G('g-bad-' + nome, 'bad-' + nome.replace('ú', 'u') + '@x.com'), override, extra);
    const cb = await nav('GET', `/api/auth/oauth/google/callback?code=${x.code}&state=${encodeURIComponent(x.state)}`, { cookie: x.cookie });
    assert.equal(cb.location, '/?oauth_error=falhou#entrar', nome);
    assert.ok(!cb.jar.bh_sid, nome);
  }
  assert.equal((await T.db.one('SELECT COUNT(*) AS n FROM accounts WHERE email LIKE ?', 'bad-%')).n, 0);
});

test('segurança: e-mail não verificado não cria conta; cancelar volta com aviso', async () => {
  let x = await begin('google', { sub: 'g-nv', email: 'nv@x.com', email_verified: false, name: 'Nao Verificada' });
  assert.equal((await nav('GET', `/api/auth/oauth/google/callback?code=${x.code}&state=${encodeURIComponent(x.state)}`, { cookie: x.cookie })).location, '/?oauth_error=sememail#entrar');
  x = await begin('google', G('g-c', 'c@x.com'));
  assert.equal((await nav('GET', `/api/auth/oauth/google/callback?error=access_denied&state=${encodeURIComponent(x.state)}`, { cookie: x.cookie })).location, '/?oauth_error=cancelado#entrar');
});

test('Apple: retorno é um POST (form_post) vindo de outro site; nome só vem na 1ª vez; segredo ES256 conferido', async () => {
  const x = await begin('apple', { sub: 'a-lu', email: 'lu@privaterelay.appleid.com', email_verified: 'true' });
  const cb = await nav('POST', '/api/auth/oauth/apple/callback', {
    cookie: x.cookie, headers: { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://appleid.apple.com' },
    form: { code: x.code, state: x.state, user: JSON.stringify({ name: { firstName: 'Luiza', lastName: 'Prado' }, email: 'lu@privaterelay.appleid.com' }) }
  });
  assert.equal(cb.status, 302); assert.equal(cb.location, '/#home'); assert.ok(cb.jar.bh_sid);
  assert.ok(appleSecretOk >= 1);
  const m = await me(cb.jar.bh_sid);
  assert.equal(m.account.nome, 'Luiza Prado'); assert.equal(m.account.needsProfile, true);
  // 2º login: a Apple não manda mais o nome; a conta é a mesma
  const y = await begin('apple', { sub: 'a-lu', email: 'lu@privaterelay.appleid.com', email_verified: true });
  const cb2 = await nav('POST', '/api/auth/oauth/apple/callback', { cookie: y.cookie, headers: { 'Sec-Fetch-Site': 'cross-site' }, form: { code: y.code, state: y.state } });
  assert.equal((await me(cb2.jar.bh_sid)).account.id, m.account.id);
});

test('Apple: o POST do callback só vale com state e cookie corretos', async () => {
  const x = await begin('apple', { sub: 'a-x', email: 'ax@x.com', email_verified: true });
  const cb = await nav('POST', '/api/auth/oauth/apple/callback', { headers: { 'Sec-Fetch-Site': 'cross-site' }, form: { code: x.code, state: x.state } });
  assert.equal(cb.location, '/?oauth_error=sessao#entrar');
});

test('as demais escritas continuam exigindo o cabeçalho X-BH (CSRF)', async () => {
  const r = await fetch(base + '/api/auth/complete', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: 'bh_sid=' + gSid }, body: '{}' });
  assert.equal(r.status, 403);
});

test('excluir conta sem senha: pede o e-mail da conta', async () => {
  const x = await begin('google', G('g-del', 'del@x.com', 'Dani Lima'));
  const cb = await nav('GET', `/api/auth/oauth/google/callback?code=${x.code}&state=${encodeURIComponent(x.state)}`, { cookie: x.cookie });
  const call = b => fetch(base + '/api/me/delete', { method: 'POST', headers: { 'X-BH': '1', 'Content-Type': 'application/json', Cookie: 'bh_sid=' + cb.jar.bh_sid }, body: JSON.stringify(b) });
  assert.equal((await call({ senha: '' })).status, 403);
  assert.equal((await call({ confirmEmail: 'outro@x.com' })).status, 403);
  assert.equal((await call({ confirmEmail: 'DEL@x.com' })).status, 200);
  assert.equal(await T.db.one('SELECT 1 FROM accounts WHERE email=?', 'del@x.com'), undefined);
  assert.equal(await T.db.one('SELECT 1 FROM identities WHERE sub=?', 'g-del'), undefined); // identidade some junto (cascata)
});
