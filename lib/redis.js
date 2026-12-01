'use strict';
/* Cliente Redis opcional. REDIS_URL vazia = desligado (tudo fica em memória, por processo).
   Contingência: comando com timeout curto, disjuntor (3 falhas seguidas = pausa de 3 s sem tentar) e reconexão automática.
   `cmd(fn)` devolve o resultado do Redis, `null` para "não existe" e `undefined` quando o Redis NÃO está disponível: quem chama usa o plano B local. */
const crypto = require('node:crypto');
const cfg = require('./config');
const metrics = require('./metrics');

const INSTANCE = metrics.INSTANCE; // o mesmo identificador dos logs/métricas, também usado nas mensagens de invalidação
const P = cfg.redisPrefix;
const st = { enabled: !!cfg.redisUrl, errors: 0, fallbacks: 0, ok: 0, reconnects: 0, rateRedis: 0, rateLocal: 0 };
let cli = null, sub = null, downUntil = 0, fails = 0, lastLog = 0, refs = 0; // refs: quantos servidores usam o cliente (testes sobem vários no mesmo processo)
const handlers = new Map(), readyCbs = [];

const logOnce = (msg, e) => { const n = Date.now(); if (n - lastLog > 10000) { lastLog = n; metrics.log('warn', msg, { err: String(e && e.message || e).slice(0, 160) }); } };

const LUA_SLIDING = `
local cur = tonumber(redis.call('GET', KEYS[1]) or '0')
local prev = tonumber(redis.call('GET', KEYS[2]) or '0')
local w = tonumber(ARGV[2])
local est = cur + prev * (1 - ((tonumber(ARGV[3]) % w) / w))
if est >= tonumber(ARGV[1]) then return 0 end
redis.call('INCR', KEYS[1]); redis.call('PEXPIRE', KEYS[1], w * 2)
return 1`;
const LUA_FIXED = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return c`;

async function init() {
  if (!st.enabled) return false;
  refs++;
  if (cli) return true;
  let IORedis;
  try { IORedis = require('ioredis'); } catch { st.enabled = false; metrics.log('error', 'redis_pacote_ausente', { dica: 'REDIS_URL definida, mas o pacote ioredis não está instalado (npm install). Seguindo sem Redis.' }); return false; }
  const o = { connectTimeout: 3000, maxRetriesPerRequest: 1, enableOfflineQueue: false, commandTimeout: cfg.redisTimeoutMs, retryStrategy: n => Math.min(200 * n, 3000), reconnectOnError: () => false };
  const me = cli = new IORedis(cfg.redisUrl, o);
  cli.defineCommand('bhSliding', { numberOfKeys: 2, lua: LUA_SLIDING });
  cli.defineCommand('bhFixed', { numberOfKeys: 1, lua: LUA_FIXED });
  cli.on('error', e => logOnce('redis_erro', e));
  cli.on('ready', () => { fails = 0; downUntil = 0; st.reconnects++; for (const f of readyCbs) { try { f(); } catch { /* ignora */ } } });
  const sb = sub = new IORedis(cfg.redisUrl, { ...o, enableOfflineQueue: true, commandTimeout: undefined });
  sb.on('error', () => {});
  sb.on('ready', () => sb.subscribe(P + 'inval').catch(() => {}));
  sb.on('message', (ch, msg) => { for (const f of handlers.get(ch) || []) { try { f(msg); } catch { /* ignora */ } } });
  await new Promise(res => { const t = setTimeout(res, 2000); me.once('ready', () => { clearTimeout(t); res(); }); });
  if (me.status !== 'ready') metrics.log('warn', 'redis_indisponivel_no_inicio', { modo: 'local (tenta reconectar sozinho)' });
  return true;
}
async function cmd(fn) {
  if (!st.enabled || !cli) return undefined;
  if (cli.status !== 'ready' || Date.now() < downUntil) { st.fallbacks++; return undefined; }
  try { const r = await fn(cli); fails = 0; st.ok++; return r === undefined ? null : r; }
  catch (e) { st.errors++; if (++fails >= 3) { downUntil = Date.now() + 3000; fails = 0; } logOnce('redis_falha_comando', e); return undefined; }
}
const up = () => !!cli && cli.status === 'ready' && Date.now() >= downUntil;
const on = (channel, f) => { const k = P + channel; handlers.set(k, [...(handlers.get(k) || []), f]); };
const onReady = f => readyCbs.push(f);
async function close() {
  if (--refs > 0) return;
  refs = 0;
  const cs = [cli, sub]; cli = sub = null;
  for (const c of cs) { try { c && c.disconnect(); } catch { /* já fechado */ } }
}
const hash = s => crypto.createHash('sha256').update(String(s)).digest('base64url').slice(0, 22); // nada de e-mail/IP em claro no Redis
const stats = () => ({ enabled: st.enabled, up: up(), status: cli ? cli.status : 'off', ...st });
module.exports = { init, cmd, up, on, onReady, close, hash, stats, INSTANCE, P, st };
