'use strict';
/* Limites de acesso. Com Redis: contagem compartilhada entre todas as instâncias. Sem Redis (ou com ele fora do ar): contagem local, por processo.
   - limiter(max, windowMs, nome): janela deslizante (login, cadastro, chat...). Devolve async chave => true se pode, false se passou do limite.
   - fixedCounter(max, windowMs, nome): janela fixa por IP (todas as rotas). Devolve async chave => true se PASSOU do limite. */
const R = require('./redis');

function memSliding(max, windowMs) {
  const hits = new Map();
  setInterval(() => { const n = Date.now(); for (const [k, v] of hits) if (!v.some(t => n - t < windowMs)) hits.delete(k); }, windowMs).unref();
  return key => {
    const n = Date.now(), a = (hits.get(key) || []).filter(t => n - t < windowMs);
    if (a.length >= max) { hits.set(key, a); return false; }
    a.push(n); hits.set(key, a); return true;
  };
}
function limiter(max, windowMs, name) {
  if (!name) throw new Error('limiter(max, windowMs, nome): o nome é obrigatório (é ele que une as instâncias no Redis).');
  const mem = memSliding(max, windowMs);
  return async key => {
    const now = Date.now(), idx = Math.floor(now / windowMs), k = `${R.P}rl:${name}:${R.hash(key)}`;
    const r = await R.cmd(c => c.bhSliding(`${k}:${idx}`, `${k}:${idx - 1}`, max, windowMs, now));
    if (r === undefined) { R.st.rateLocal++; return mem(key); }
    R.st.rateRedis++; return r === 1;
  };
}
function fixedCounter(max, windowMs, name) {
  const hits = new Map();
  setInterval(() => { const n = Date.now(); for (const [k, e] of hits) if (n - e.t > windowMs) hits.delete(k); }, windowMs).unref();
  return async key => {
    const r = await R.cmd(c => c.bhFixed(`${R.P}rl:${name}:${R.hash(key)}`, windowMs));
    if (r !== undefined) { R.st.rateRedis++; return r > max; }
    R.st.rateLocal++;
    const now = Date.now(); let e = hits.get(key);
    if (!e || now - e.t > windowMs) { e = { t: now, n: 0 }; hits.set(key, e); }
    return ++e.n > max;
  };
}
/* Limite que conta só as FALHAS (login): quem acerta a senha nunca é barrado por ter entrado várias vezes.
   blocked(chave) -> true se já falhou demais na janela; fail(chave) registra uma falha; clear(chave) zera (depois de um acerto). Janela fixa. */
function failLimiter(max, windowMs, name) {
  if (!name) throw new Error('failLimiter(max, windowMs, nome): o nome é obrigatório.');
  const mem = new Map();
  setInterval(() => { const n = Date.now(); for (const [k, e] of mem) if (n - e.t > windowMs) mem.delete(k); }, windowMs).unref();
  const rk = key => `${R.P}rl:${name}:${R.hash(key)}`;
  const cur = key => { const e = mem.get(key); return e && Date.now() - e.t <= windowMs ? e : null; };
  return {
    async blocked(key) {
      const r = await R.cmd(c => c.get(rk(key)));
      if (r !== undefined) return Number(r || 0) >= max;
      const e = cur(key); return !!e && e.n >= max;
    },
    async fail(key) {
      const r = await R.cmd(c => c.bhFixed(rk(key), windowMs));
      if (r !== undefined) return;
      let e = cur(key); if (!e) { e = { t: Date.now(), n: 0 }; mem.set(key, e); }
      e.n++;
    },
    async clear(key) { await R.cmd(c => c.del(rk(key))); mem.delete(key); }
  };
}
module.exports = { limiter, fixedCounter, failLimiter };
