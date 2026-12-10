'use strict';
const crypto = require('node:crypto');
const { one, run, now } = require('./db');

const cfg = require('./config');
/* Hash de senha: scrypt com parâmetros GRAVADOS no próprio hash ("scrypt$ln=15,r=8,p=1$salt$hash"), então o custo pode subir sem invalidar ninguém.
   Formato antigo ("scrypt$salt$hash", N=2^14) continua válido e é regravado no custo atual no próximo login correto. */
const LEGACY = { ln: 14, r: 8, p: 1 };
const scrypt = (pw, salt, { ln, r, p }) => new Promise((res, rej) =>
  crypto.scrypt(pw, salt, 64, { N: 2 ** ln, r, p, maxmem: 128 * 2 ** ln * r * 2 + 1048576 }, (e, k) => e ? rej(e) : res(k)));
const current = () => ({ ln: cfg.scryptLogN, r: 8, p: 1 });
function parse(stored) {
  const parts = String(stored).split('$');
  if (parts[0] !== 'scrypt') return null;
  if (parts.length === 3 && parts[1] && parts[2]) return { ...LEGACY, salt: parts[1], hash: parts[2] };
  const m = parts.length === 4 && /^ln=(\d{1,2}),r=(\d{1,2}),p=(\d{1,2})$/.exec(parts[1]);
  if (!m || !parts[2] || !parts[3]) return null;
  const [ln, r, p] = [+m[1], +m[2], +m[3]];
  if (ln < 10 || ln > 20 || r < 1 || r > 16 || p < 1 || p > 16) return null; // parâmetros absurdos num hash adulterado não podem esgotar a memória
  return { ln, r, p, salt: parts[2], hash: parts[3] };
}

/* No máximo HASH_CONCURRENCY hashes ao mesmo tempo (cada um segura dezenas de MiB). Quem passa da fila recebe 503 em vez de esgotar a memória. */
let active = 0; const waiters = []; const hstat = { rejected: 0, peakQueue: 0 };
async function withSlot(fn) {
  if (active >= cfg.hashConcurrency) {
    if (waiters.length >= cfg.hashQueueMax) { hstat.rejected++; const { HttpError } = require('./http'); throw new HttpError(503, 'Muitos acessos ao mesmo tempo. Tente de novo em alguns segundos.'); }
    await new Promise(r => waiters.push(r)); hstat.peakQueue = Math.max(hstat.peakQueue, waiters.length);
  } else active++;
  try { return await fn(); } finally { const n = waiters.shift(); if (n) n(); else active--; }
}
const hashStats = () => ({ concurrency: cfg.hashConcurrency, active, queued: waiters.length, rejected: hstat.rejected, peakQueue: hstat.peakQueue, logN: cfg.scryptLogN });

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16), c = current();
  const k = await withSlot(() => scrypt(pw, salt, c));
  return `scrypt$ln=${c.ln},r=${c.r},p=${c.p}$${salt.toString('base64')}$${k.toString('base64')}`;
}
async function verifyPassword(pw, stored) {
  const h = parse(stored); if (!h) return false;
  const k = await withSlot(() => scrypt(pw, Buffer.from(h.salt, 'base64'), h));
  const hb = Buffer.from(h.hash, 'base64');
  return hb.length === k.length && crypto.timingSafeEqual(hb, k);
}
/* true se o hash guardado é do formato antigo ou de um custo menor que o configurado hoje */
function needsRehash(stored) { const h = parse(stored), c = current(); return !!h && (h.ln < c.ln || h.r < c.r || h.p < c.p || String(stored).split('$').length === 3); }
let dummy;
async function burnTime(pw) { dummy = dummy || await hashPassword('x'); await verifyPassword(pw, dummy); }

const sha = v => crypto.createHash('sha256').update(v).digest('hex');
const token = () => crypto.randomBytes(32).toString('base64url');

const SESSION_SEC = 180 * 86400, SESSION_MS = SESSION_SEC * 1000;
async function createSession(accountId) {
  const t = token();
  await run('INSERT INTO sessions(token_hash,account_id,expires_at,created_at) VALUES(?,?,?,?)', sha(t), accountId, Date.now() + SESSION_MS, Date.now());
  return t;
}
async function sessionAccount(t) {
  if (!t) return null;
  const h = sha(t);
  /* Uma consulta só (sessão + conta): cada requisição logada fazia duas idas ao banco. */
  const row = await one('SELECT a.*, s.expires_at AS s_exp FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=?', h);
  if (!row) return null;
  const { s_exp, ...acc } = row;
  if (s_exp < Date.now()) { await run('DELETE FROM sessions WHERE token_hash=?', h); return null; }
  const renew = s_exp - Date.now() < SESSION_MS * 0.8;
  if (renew) await run('UPDATE sessions SET expires_at=? WHERE token_hash=?', Date.now() + SESSION_MS, h);
  if (renew) Object.defineProperty(acc, '__renewed', { value: true, enumerable: false });
  return acc;
}
const destroySession = async t => { if (t) await run('DELETE FROM sessions WHERE token_hash=?', sha(t)); };
setInterval(async () => { try { await run('DELETE FROM sessions WHERE expires_at<?', Date.now()); await run('DELETE FROM reset_tokens WHERE expires_at<?', Date.now()); } catch { /* tenta de novo na próxima hora */ } }, 36e5).unref();

const { limiter, failLimiter } = require('./ratelimit');
module.exports = { SESSION_SEC, failLimiter, hashPassword, verifyPassword, needsRehash, hashStats, burnTime, sha, token, createSession, sessionAccount, destroySession, limiter, now };
