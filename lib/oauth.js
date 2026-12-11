'use strict';
/* Login com Google e Apple (OpenID Connect, "authorization code" no servidor). Sem dependências: só node:crypto e fetch.
   - O navegador vai ao provedor e volta para /api/auth/oauth/<provedor>/callback com um código.
   - O servidor troca o código pelo id_token usando o segredo do app, CONFERE a assinatura (chaves públicas do provedor),
     o emissor, o público (client id), a validade e o nonce, e só então confia no e-mail e no identificador (sub).
   - "state" assinado (HMAC) + cookie de amarração: quem abre o callback precisa ser o mesmo navegador que iniciou o login. */
const crypto = require('node:crypto');
const cfg = require('./config');

const b64u = v => Buffer.from(v).toString('base64url');
const sha = v => crypto.createHash('sha256').update(v).digest('hex');
const BIND_COOKIE = 'bh_oa';

let fallbackSecret = null;
function secret() {
  if (cfg.oauthSecret) return cfg.oauthSecret;
  if (!fallbackSecret) { fallbackSecret = crypto.randomBytes(32).toString('hex'); console.warn('[oauth] OAUTH_STATE_SECRET não definido: usando um segredo temporário (login social falha se a instância reiniciar no meio ou se houver mais de uma instância).'); }
  return fallbackSecret;
}
const hmac = v => crypto.createHmac('sha256', secret()).update(v).digest('base64url');
const safeEq = (a, b) => { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); };

const PROVIDERS = {
  google: { label: 'Google', cfg: cfg.google, issuers: ['https://accounts.google.com', 'accounts.google.com'], scope: 'openid email profile', ready: () => !!(cfg.google.clientId && cfg.google.clientSecret) },
  apple: { label: 'Apple', cfg: cfg.apple, issuers: ['https://appleid.apple.com'], scope: 'name email', ready: () => !!(cfg.apple.clientId && cfg.apple.teamId && cfg.apple.keyId && cfg.apple.privateKey) }
};
const known = p => Object.prototype.hasOwnProperty.call(PROVIDERS, p);
const enabled = p => known(p) && PROVIDERS[p].ready();
const status = () => ({ google: enabled('google'), apple: enabled('apple') });
const redirectUri = p => `${cfg.baseUrl}/api/auth/oauth/${p}/callback`;

/* ---- state assinado ---- */
function signState(obj) { const body = b64u(JSON.stringify(obj)); return body + '.' + hmac(body); }
function readState(s) {
  const [body, sig] = String(s || '').split('.');
  if (!body || !sig || !safeEq(sig, hmac(body))) return null;
  try { const o = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); return o && o.e > Date.now() ? o : null; } catch { return null; }
}

/* ---- cookie de amarração (SameSite=None no Apple, porque o retorno é um POST vindo de outro site) ---- */
const bindCookie = (value, maxAge) => `${BIND_COOKIE}=${value}; Path=/api/auth/oauth; HttpOnly; Max-Age=${maxAge}; ` + (cfg.cookieSecure ? 'SameSite=None; Secure' : 'SameSite=Lax');
function cookieOf(header, name) {
  for (const part of String(header || '').split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim(); }
  return '';
}

/* Endereço para onde mandar o navegador + cookie de amarração */
function start(p) {
  const P = PROVIDERS[p], n = crypto.randomBytes(18).toString('base64url');
  const state = signState({ p, n, e: Date.now() + 10 * 60e3 });
  const q = new URLSearchParams({ client_id: P.cfg.clientId, redirect_uri: redirectUri(p), response_type: 'code', scope: P.scope, state, nonce: sha(n) });
  if (p === 'apple') q.set('response_mode', 'form_post'); else q.set('prompt', 'select_account');
  return { url: P.cfg.authUrl + (P.cfg.authUrl.includes('?') ? '&' : '?') + q, cookie: bindCookie(n, 600) };
}

/* ---- segredo do cliente da Apple: JWT ES256 assinado com a chave .p8, renovado a cada hora ---- */
let appleSecret = null;
function appleClientSecret() {
  const now = Math.floor(Date.now() / 1000);
  if (appleSecret && appleSecret.exp - 300 > now) return appleSecret.jwt;
  const A = cfg.apple, exp = now + 3600;
  const head = b64u(JSON.stringify({ alg: 'ES256', kid: A.keyId, typ: 'JWT' }));
  const body = b64u(JSON.stringify({ iss: A.teamId, iat: now, exp, aud: 'https://appleid.apple.com', sub: A.clientId }));
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key: A.privateKey, dsaEncoding: 'ieee-p1363' });
  appleSecret = { jwt: head + '.' + body + '.' + b64u(sig), exp };
  return appleSecret.jwt;
}

/* ---- chaves públicas do provedor (guardadas por 1 h; uma busca nova por minuto, no máximo, se aparecer uma chave desconhecida) ---- */
const JWKS = {};
async function jwk(p, kid) {
  const c = JWKS[p] || (JWKS[p] = { keys: [], at: 0 });
  const find = () => c.keys.find(k => k.kid === kid);
  if (find() && Date.now() - c.at < 36e5) return find();
  if (Date.now() - c.at > 60e3 || !c.keys.length) {
    const r = await fetch(PROVIDERS[p].cfg.jwksUrl, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('jwks ' + r.status);
    c.keys = (await r.json()).keys || []; c.at = Date.now();
  }
  return find();
}

async function verifyIdToken(p, idt, nonceHash) {
  const parts = String(idt || '').split('.');
  if (parts.length !== 3) throw new Error('id_token mal formado');
  const head = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  if (head.alg !== 'RS256') throw new Error('algoritmo não aceito');
  const key = await jwk(p, head.kid);
  if (!key) throw new Error('chave desconhecida');
  const ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), crypto.createPublicKey({ key, format: 'jwk' }), Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('assinatura inválida');
  const c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')), now = Date.now() / 1000;
  if (!PROVIDERS[p].issuers.includes(c.iss)) throw new Error('emissor inválido');
  if (![].concat(c.aud).includes(PROVIDERS[p].cfg.clientId)) throw new Error('público inválido');
  if (!(c.exp > now - 60) || !(c.iat < now + 300)) throw new Error('token vencido');
  if (!c.sub || !c.nonce || !safeEq(c.nonce, nonceHash)) throw new Error('nonce inválido');
  return c;
}

/* Troca o código pelo id_token e devolve os dados confirmados da pessoa */
async function exchange(p, code, n) {
  const P = PROVIDERS[p];
  const body = new URLSearchParams({ grant_type: 'authorization_code', code: String(code), redirect_uri: redirectUri(p), client_id: P.cfg.clientId, client_secret: p === 'apple' ? appleClientSecret() : P.cfg.clientSecret });
  const r = await fetch(P.cfg.tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body, signal: AbortSignal.timeout(10000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id_token) throw new Error(`token ${r.status} ${j.error || ''}`.trim());
  const c = await verifyIdToken(p, j.id_token, sha(n));
  return { sub: String(c.sub), email: String(c.email || '').trim().toLowerCase(), verified: c.email_verified === true || c.email_verified === 'true', name: String(c.name || '').trim() };
}

module.exports = { PROVIDERS, known, enabled, status, start, readState, exchange, bindCookie, cookieOf, safeEq, BIND_COOKIE };
