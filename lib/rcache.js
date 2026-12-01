'use strict';
/* Cache de respostas públicas (GET sem login), em duas camadas:
     L1 por processo (memória)  ->  L2 no Redis (compartilhado entre instâncias).
   Avalanche: pedidos idênticos ao mesmo tempo viram UM cálculo por processo (inflight) e, com Redis, UM por todas as instâncias (trava SET NX):
   quem perde a disputa espera o resultado aparecer no Redis (até ~300 ms) e só calcula sozinho se ele não aparecer.
   Sem Redis ou com ele fora do ar: só L1 + inflight (como antes). */
const R = require('./redis');
const cache = require('./cache');

const L1 = new Map(), inflight = new Map();
const S = { l1: 0, l2: 0, miss: 0, coalesced: 0, lockWaits: 0, stored: 0 };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MAX_L2 = 1024 * 1024; // respostas maiores só ficam em memória local

function put(key, ver, body, ttl, fromL2) {
  if (cache.ver !== ver) return { body, gz: null }; // houve escrita durante o cálculo: serve, mas não guarda
  if (L1.size >= 300) L1.clear();
  const e = { v: ver, exp: Date.now() + (fromL2 ? Math.min(ttl, 1500) : ttl), body, gz: null };
  L1.set(key, e); S.stored++; return e;
}
async function getOrCompute(key, ttl, compute) {
  const ver = cache.ver, shared = cache.shared, e1 = L1.get(key);
  if (e1 && e1.v === ver && Date.now() < e1.exp) { S.l1++; return { entry: e1, hit: true }; }
  const fk = shared + '|' + ver + '|' + key;
  const running = inflight.get(fk);
  if (running) { S.coalesced++; return running; }
  const p = (async () => {
    const rk = `${R.P}rc:${shared}:${R.hash(key)}`, lk = rk + ':lock';
    const got = await R.cmd(c => c.getBuffer(rk));
    if (got) { S.l2++; return { entry: put(key, ver, got, ttl, true), hit: true }; }
    let locked = false;
    if (got === null) { // Redis no ar e sem cópia: disputa quem calcula
      const l = await R.cmd(c => c.set(lk, '1', 'PX', 4000, 'NX'));
      if (l === 'OK') locked = true;
      else if (l === null) {
        S.lockWaits++;
        for (let i = 0; i < 12; i++) {
          await sleep(25);
          const b = await R.cmd(c => c.getBuffer(rk));
          if (b) { S.l2++; return { entry: put(key, ver, b, ttl, true), hit: true }; }
          if (b === undefined) break;
        }
      }
    }
    try {
      S.miss++;
      const body = await compute();
      const entry = put(key, ver, body, ttl, false);
      if (got === null && body.length < MAX_L2 && cache.ver === ver) await R.cmd(c => c.set(rk, body, 'PX', ttl));
      return { entry, hit: false };
    } finally { if (locked) R.cmd(c => c.del(lk)); }
  })().finally(() => inflight.delete(fk));
  inflight.set(fk, p);
  return p;
}
module.exports = { getOrCompute, stats: () => ({ ...S, l1Size: L1.size }) };
